/* Emerald Woods 日本語化 version.dll
 * ・ブラウザー（メイン）プロセスだけで動く。
 * ・DLL に入れた日本語化の JS・訳・フォントを %LOCALAPPDATA%\EmeraldWoodsJP に書き出す。
 * ・resources\app\package.json を開くときに、main を ewjp_main.js にした写しを渡す。
 * ・resources\app\ewjp_main.js を開くときに、書き出した ewjp_main.js を渡す。
 * ゲームのファイルは書き換えない。
 */
#include <windows.h>
#include <shlobj.h>
#include <wchar.h>

void proxy_init(void);

static WCHAR g_dir[MAX_PATH];        /* 書き出し先 */
static WCHAR g_pkg[MAX_PATH * 2];    /* 本物の package.json の場所 */
static WCHAR g_main[MAX_PATH * 2];   /* resources\app\ewjp_main.js（存在しない名前） */
static WCHAR g_vpkg[MAX_PATH];       /* 差し替えの package.json */
static WCHAR g_vmain[MAX_PATH];      /* 書き出した ewjp_main.js */
static HMODULE g_self;

typedef HANDLE (WINAPI *CreateFileW_t)(LPCWSTR, DWORD, DWORD, LPSECURITY_ATTRIBUTES, DWORD, DWORD, HANDLE);
static CreateFileW_t real_CreateFileW;

/* \\?\ を外して比べる */
static const WCHAR *strip_prefix(const WCHAR *p)
{
    if (p && p[0] == L'\\' && p[1] == L'\\' && p[2] == L'?' && p[3] == L'\\') return p + 4;
    return p;
}
static int same_path(const WCHAR *a, const WCHAR *b)
{
    a = strip_prefix(a);
    for (; *a && *b; a++, b++) {
        WCHAR x = *a == L'/' ? L'\\' : towlower(*a);
        WCHAR y = *b == L'/' ? L'\\' : towlower(*b);
        if (x != y) return 0;
    }
    return *a == 0 && *b == 0;
}

static HANDLE WINAPI hook_CreateFileW(LPCWSTR name, DWORD acc, DWORD share, LPSECURITY_ATTRIBUTES sa, DWORD disp, DWORD flags, HANDLE tmpl)
{
    if (name) {
        if (g_vpkg[0] && same_path(name, g_pkg)) name = g_vpkg;
        else if (g_vmain[0] && same_path(name, g_main)) name = g_vmain;
    }
    return real_CreateFileW(name, acc, share, sa, disp, flags, tmpl);
}

/* EXE の取り込み表の CreateFileW を差し替える */
static void patch_iat(void)
{
    BYTE *base = (BYTE *)GetModuleHandleW(NULL);
    IMAGE_DOS_HEADER *dos = (IMAGE_DOS_HEADER *)base;
    IMAGE_NT_HEADERS *nt = (IMAGE_NT_HEADERS *)(base + dos->e_lfanew);
    IMAGE_DATA_DIRECTORY *dd = &nt->OptionalHeader.DataDirectory[IMAGE_DIRECTORY_ENTRY_IMPORT];
    IMAGE_IMPORT_DESCRIPTOR *imp;
    if (!dd->VirtualAddress) return;
    for (imp = (IMAGE_IMPORT_DESCRIPTOR *)(base + dd->VirtualAddress); imp->Name; imp++) {
        const char *dll = (const char *)(base + imp->Name);
        IMAGE_THUNK_DATA *oft, *ft;
        if (lstrcmpiA(dll, "KERNEL32.dll") != 0) continue;
        oft = (IMAGE_THUNK_DATA *)(base + (imp->OriginalFirstThunk ? imp->OriginalFirstThunk : imp->FirstThunk));
        ft = (IMAGE_THUNK_DATA *)(base + imp->FirstThunk);
        for (; oft->u1.AddressOfData; oft++, ft++) {
            IMAGE_IMPORT_BY_NAME *ibn;
            DWORD old;
            if (IMAGE_SNAP_BY_ORDINAL(oft->u1.Ordinal)) continue;
            ibn = (IMAGE_IMPORT_BY_NAME *)(base + oft->u1.AddressOfData);
            if (lstrcmpA((const char *)ibn->Name, "CreateFileW") != 0) continue;
            real_CreateFileW = (CreateFileW_t)ft->u1.Function;
            VirtualProtect(&ft->u1.Function, sizeof(ULONG_PTR), PAGE_READWRITE, &old);
            ft->u1.Function = (ULONG_PTR)hook_CreateFileW;
            VirtualProtect(&ft->u1.Function, sizeof(ULONG_PTR), old, &old);
        }
    }
}

/* 中身が違うときだけ書く */
static int write_if_changed(const WCHAR *path, const void *data, DWORD size)
{
    HANDLE h = CreateFileW(path, GENERIC_READ, FILE_SHARE_READ, NULL, OPEN_EXISTING, 0, NULL);
    if (h != INVALID_HANDLE_VALUE) {
        DWORD sz = GetFileSize(h, NULL), rd = 0;
        int same = 0;
        if (sz == size) {
            BYTE *buf = (BYTE *)HeapAlloc(GetProcessHeap(), 0, size ? size : 1);
            if (buf && ReadFile(h, buf, size, &rd, NULL) && rd == size && memcmp(buf, data, size) == 0) same = 1;
            if (buf) HeapFree(GetProcessHeap(), 0, buf);
        }
        CloseHandle(h);
        if (same) return 1;
    }
    h = CreateFileW(path, GENERIC_WRITE, 0, NULL, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, NULL);
    if (h == INVALID_HANDLE_VALUE) return 0;
    {
        DWORD wr = 0;
        BOOL ok = WriteFile(h, data, size, &wr, NULL);
        CloseHandle(h);
        return ok && wr == size;
    }
}

static int extract(int id, const WCHAR *name)
{
    HRSRC r = FindResourceW(g_self, MAKEINTRESOURCEW(id), L"EWJP");
    HGLOBAL g;
    WCHAR path[MAX_PATH];
    if (!r || !(g = LoadResource(g_self, r))) return 0;
    wsprintfW(path, L"%s\\%s", g_dir, name);
    return write_if_changed(path, LockResource(g), SizeofResource(g_self, r));
}

/* 本物の package.json を読み、"main" を ewjp_main.js に替えた写しを作る */
static int make_package(void)
{
    HANDLE h = CreateFileW(g_pkg, GENERIC_READ, FILE_SHARE_READ, NULL, OPEN_EXISTING, 0, NULL);
    char buf[8192], out[8400], mainv[MAX_PATH];
    DWORD rd = 0;
    char *p, *q, *e;
    int n;
    WCHAR wmain[MAX_PATH];
    if (h == INVALID_HANDLE_VALUE) return 0;
    ReadFile(h, buf, sizeof(buf) - 1, &rd, NULL);
    CloseHandle(h);
    buf[rd] = 0;
    p = strstr(buf, "\"main\"");
    if (!p) return 0;
    q = strchr(p + 6, ':');
    if (!q) return 0;
    q = strchr(q, '"');
    if (!q) return 0;
    e = strchr(q + 1, '"');
    if (!e || e - q - 1 >= MAX_PATH) return 0;
    memcpy(mainv, q + 1, e - q - 1);
    mainv[e - q - 1] = 0;
    n = (int)(q + 1 - buf);
    memcpy(out, buf, n);
    lstrcpyA(out + n, "ewjp_main.js");
    lstrcatA(out, e);
    MultiByteToWideChar(CP_UTF8, 0, mainv, -1, wmain, MAX_PATH);
    SetEnvironmentVariableW(L"EWJP_MAIN", wmain);
    wsprintfW(g_vpkg, L"%s\\package.json", g_dir);
    return write_if_changed(g_vpkg, out, lstrlenA(out));
}

static void setup(void)
{
    WCHAR exe[MAX_PATH], *s;
    WCHAR base[MAX_PATH];
    if (wcsstr(GetCommandLineW(), L"--type=")) return; /* 子プロセスでは何もしない */
    GetModuleFileNameW(NULL, exe, MAX_PATH);
    s = wcsrchr(exe, L'\\');
    if (!s) return;
    *s = 0;
    wsprintfW(g_pkg, L"%s\\resources\\app\\package.json", exe);
    wsprintfW(g_main, L"%s\\resources\\app\\ewjp_main.js", exe);
    if (GetFileAttributesW(g_pkg) == INVALID_FILE_ATTRIBUTES) return; /* asar 版などは対象外 */
    if (FAILED(SHGetFolderPathW(NULL, CSIDL_LOCAL_APPDATA, NULL, 0, base))) {
        if (!GetTempPathW(MAX_PATH, base)) return;
    }
    wsprintfW(g_dir, L"%s\\EmeraldWoodsJP", base);
    CreateDirectoryW(g_dir, NULL);
    if (!extract(1, L"ewjp_main.js") || !extract(2, L"ewjp_rt.js") || !extract(3, L"ja.json") || !extract(4, L"ewjp_font.ttf") ||
        !extract(5, L"ewjp_patch.js") || !extract(6, L"acorn.js") || !extract(7, L"walk.js")) return;
    wsprintfW(g_vmain, L"%s\\ewjp_main.js", g_dir);
    SetEnvironmentVariableW(L"EWJP_DIR", g_dir);
    if (!make_package()) { g_vpkg[0] = 0; return; }
    patch_iat();
}

BOOL WINAPI DllMain(HINSTANCE inst, DWORD reason, LPVOID res)
{
    if (reason == DLL_PROCESS_ATTACH) {
        g_self = inst;
        DisableThreadLibraryCalls(inst);
        proxy_init();
        setup();
    }
    return TRUE;
}

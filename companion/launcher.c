// Portable Windows build. Keep Chrome's native messaging handles in-process.
#include <windows.h>
#include <shellapi.h>
#include <wchar.h>
int WINAPI wWinMain(HINSTANCE instance,HINSTANCE prev,LPWSTR cmd,int show) {
    static wchar_t exe[32768],base[32768],script[32768],dll[32768];
    DWORD n=GetModuleFileNameW(NULL,exe,32768);
    if (!n || n>32700) return 1;
    wcscpy(base,exe);
    wcsrchr(base,L'\\')[1]=0;
    wcscpy(script,base); wcscat(script,L"main.py");
    wcscpy(dll,base); wcscat(dll,L"python312.dll");
    SetDllDirectoryW(base);
    HMODULE lib=LoadLibraryW(dll);
    typedef int (__cdecl *mainfn)(int,wchar_t**);
    mainfn pymain=lib?(mainfn)GetProcAddress(lib,"Py_Main"):NULL;
    if(!pymain){MessageBoxW(NULL,L"Please extract the entire ZIP first.",L"VSD",MB_ICONERROR);return 1;}
    int argc=0;
    LPWSTR *args=CommandLineToArgvW(GetCommandLineW(),&argc);
    if(!args||argc<1||argc>12)return 1;
    wchar_t *av[16]={exe,L"-B",script};
    for(int i=1;i<argc;i++)av[i+2]=args[i];
    int result=pymain(argc+2,av);
    if(result && argc==1)MessageBoxW(NULL,L"Startup failed. Check Python and Qt dependencies.",L"VSD",MB_ICONERROR);
    return result;
}

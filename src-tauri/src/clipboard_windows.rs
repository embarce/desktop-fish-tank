//! Native Windows file clipboard: an owned UTF-16 CF_HDROP via OLE, never text.
use super::*;
use std::path::PathBuf;
use std::{
    ffi::c_void,
    mem, ptr,
    sync::{
        atomic::{AtomicIsize, Ordering},
        Mutex,
    },
};
use windows::core::{IUnknown, IUnknownImpl, Interface};
use windows::Win32::Foundation::{E_INVALIDARG, E_NOTIMPL, E_OUTOFMEMORY, S_OK};
use windows::Win32::System::Com::{IDataObject, IDataObject_Impl, IDispatch};
use windows::Win32::{
    Foundation::{HANDLE, HGLOBAL},
    System::{
        Com::{
            CoCreateInstance, IEnumFORMATETC, CLSCTX_INPROC_SERVER, DATADIR_GET, DVASPECT_CONTENT,
            FORMATETC, STGMEDIUM, TYMED_HGLOBAL,
        },
        DataExchange::{self, GetClipboardSequenceNumber},
        Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE, GMEM_ZEROINIT},
        Ole::{self, CF_HDROP},
    },
    UI::Shell::DROPFILES,
};

static LOCK: Mutex<()> = Mutex::new(());
static OWN_WRITE: AtomicIsize = AtomicIsize::new(0);
/// Native Windows OLE file-list writer for the existing shelf export protocol.
/// It does not clip text or modify cached bytes. OLE handles paste ownership.
fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().collect()
}

/// Build a CF_HDROP buffer. No associated text item or text NULs in FORMATETC.
unsafe fn drop_buffer(paths: &[Vec<u16>]) -> Result<HANDLE, String> {
    let header = mem::size_of::<DROPFILES>();
    let units: usize = paths.iter().map(|p| p.len() + 1).sum();
    let memory = unsafe {
        GlobalAlloc(GMEM_MOVEABLE | GMEM_ZEROINIT, header + units * 2)
            .map_err(|_| "无法分配文件剪贴板内存")?
    };
    let data = unsafe { GlobalLock(memory) };
    if data.is_null() {
        let _ = unsafe { windows::Win32::Foundation::GlobalFree(Some(memory)) };
        return Err("无法锁定文件剪贴板内存".into());
    }
    let drop: DROPFILES = DROPFILES {
        pFiles: header as u32,
        pt: Default::default(),
        fNC: Default::default(),
        fWide: true.into(),
    };
    unsafe {
        ptr::copy_nonoverlapping(&drop as *const _ as *const u8, data as *mut u8, header);
        let mut output = (data as *mut u8).add(header) as *mut u16;
        for path in paths {
            ptr::copy_nonoverlapping(path.as_ptr(), output, path.len());
            output = output.add(path.len());
            *output = 0;
            output = output.add(1);
        }
        let _ = GlobalUnlock(memory);
    }
    Ok(HANDLE(memory.0))
}

// windows-rs provides lifetime/refcount handling; each GetData transfers a
// freshly allocated GMEM_MOVEABLE HGLOBAL into the returned STGMEDIUM per the
// OLE contract. Shared paths stay read-only after publication.
#[windows::core::implement(IDataObject, IDispatch)]
struct FileDrop {
    paths: Vec<Vec<u16>>,
}
impl IDataObject_Impl for FileDrop_Impl {
    fn GetData(&self, format: *const FORMATETC) -> windows::core::Result<STGMEDIUM> {
        let Some(f) = (unsafe { format.as_ref() }) else {
            return Err(E_INVALIDARG.into());
        };
        if f.cfFormat == CF_HDROP.0
            && f.dwAspect == DVASPECT_CONTENT.0
            && f.lindex == -1
            && (f.tymed & TYMED_HGLOBAL.0 as u32) != 0
        {
            let handle = unsafe { drop_buffer(&self.paths) }.map_err(|_| E_OUTOFMEMORY)?;
            return Ok(unsafe {
                mem::transmute(STGMEDIUM {
                    tymed: 1,
                    u: mem::transmute_copy(&handle),
                    pUnkForRelease: Default::default(),
                })
            });
        }
        Err(E_NOTIMPL.into())
    }
    fn GetDataHere(&self, _: *const FORMATETC, _: *mut STGMEDIUM) -> windows::core::Result<()> {
        Err(E_NOTIMPL.into())
    }
    fn GetCanonicalFormatEtc(
        &self,
        _: *const FORMATETC,
        _: *mut FORMATETC,
    ) -> windows::core::HRESULT {
        E_NOTIMPL
    }
    fn SetData(
        &self,
        _: *const FORMATETC,
        _: *const STGMEDIUM,
        _: windows::core::BOOL,
    ) -> windows::core::Result<()> {
        Err(E_NOTIMPL.into())
    }
    fn DAdvise(
        &self,
        _: *const FORMATETC,
        _: u32,
        _: windows::core::Ref<windows::Win32::System::Com::IAdviseSink>,
    ) -> windows::core::Result<u32> {
        Err(E_NOTIMPL.into())
    }
    fn DUnadvise(&self, _: u32) -> windows::core::Result<()> {
        Err(E_NOTIMPL.into())
    }
    fn EnumDAdvise(&self) -> windows::core::Result<windows::Win32::System::Com::IEnumSTATDATA> {
        Err(E_NOTIMPL.into())
    }
    fn QueryGetData(&self, format: *const FORMATETC) -> windows::core::HRESULT {
        let Some(f) = (unsafe { format.as_ref() }) else {
            return E_INVALIDARG;
        };
        if f.cfFormat == CF_HDROP.0
            && f.dwAspect == DVASPECT_CONTENT.0
            && f.lindex == -1
            && (f.tymed & TYMED_HGLOBAL.0 as u32) != 0
            && f.ptd.is_null()
        {
            S_OK
        } else {
            E_NOTIMPL
        }
    }
    fn EnumFormatEtc(&self, direction: u32) -> windows::core::Result<IEnumFORMATETC> {
        if direction != DATADIR_GET.0 as u32 {
            return Err(E_NOTIMPL.into());
        }
        // Windows' standard enumerator. It returns only CF_HDROP on the next call.
        let clsid = windows::core::GUID::from_u128(0x1f121ee5_3e43_4f3d_bfa5_00a6d1e8e1ee);
        unsafe { CoCreateInstance(&clsid, None::<&IUnknown>, CLSCTX_INPROC_SERVER) }
    }
}

impl windows::Win32::System::Com::IDispatch_Impl for FileDrop_Impl {
    fn GetTypeInfoCount(&self) -> windows::core::Result<u32> {
        Err(E_NOTIMPL.into())
    }
    fn GetTypeInfo(
        &self,
        _: u32,
        _: u32,
    ) -> windows::core::Result<windows::Win32::System::Com::ITypeInfo> {
        Err(E_NOTIMPL.into())
    }
    fn GetIDsOfNames(
        &self,
        _: *const windows::core::GUID,
        _: *const windows::core::PCWSTR,
        _: u32,
        _: u32,
        _: *mut i32,
    ) -> windows::core::Result<()> {
        Err(E_NOTIMPL.into())
    }
    fn Invoke(
        &self,
        _: i32,
        _: *const windows::core::GUID,
        _: u32,
        _: windows::Win32::System::Com::DISPATCH_FLAGS,
        _: *const windows::Win32::System::Com::DISPPARAMS,
        _: *mut windows::Win32::System::Variant::VARIANT,
        _: *mut windows::Win32::System::Com::EXCEPINFO,
        _: *mut u32,
    ) -> windows::core::Result<()> {
        Err(E_NOTIMPL.into())
    }
}

/// Only after a file has actually been published, a matching sequence token
/// consumes it. Prevents a Windows alert such as "paste blocked" from marking a
/// different clipboard payload as our own. No file or text payload is bundled.
fn record_own_publish() {
    OWN_WRITE.store(change_count(), Ordering::SeqCst);
}

/// Each write has a single sequence number. A snapshot never compares high
/// bits of a wrapped counter or resets the token when no clipboard write took place.
fn is_own_current_write() -> bool {
    let token = OWN_WRITE.swap(0, Ordering::SeqCst);
    token != 0 && token == change_count()
}

pub fn write_files(paths: &[PathBuf]) -> Result<(), String> {
    let files: Vec<Vec<u16>> = paths
        .iter()
        .map(|path| wide(&path.to_string_lossy()))
        .collect();
    let guard = LOCK.lock().unwrap_or_else(|p| p.into_inner());
    let initialized = unsafe { Ole::OleInitialize(None) };
    if initialized.is_err() {
        return Err("无法初始化文件剪贴板".into());
    }
    struct Uninit(bool);
    impl Drop for Uninit {
        fn drop(&mut self) {
            if self.0 {
                unsafe {
                    Ole::OleUninitialize();
                }
            }
        }
    }
    let _uninit = Uninit(true);
    // A list with an embedded NUL (or empty path) would truncate at CF_HDROP.
    if files.is_empty() || files.iter().any(|p| p.is_empty() || p.contains(&0)) {
        return Err("文件列表为空或文件名包含无效字符".into());
    }
    let object: IDataObject = FileDrop { paths: files }.into();
    unsafe {
        Ole::OleSetClipboard(&object).map_err(|_| "写入系统文件剪贴板失败".to_string())?;
    }
    let result: Result<(), String> = unsafe {
        Ole::OleFlushClipboard().map_err(|_| "无法提交系统文件剪贴板".to_string())
    };
    if result.is_ok() {
        record_own_publish();
    }
    drop(_uninit);
    drop(guard);
    result
}

/// Accept only real CF_HDROP paths, never HTML/RTF text or raw image bytes.
/// File-manager copies can be enumerated without collecting clipboard history.
/// File capture for Windows is a separate follow-up; never read the file URL
/// or its optional text representation as text history.
#[cfg(test)]
fn drop_paths(memory: &[u8]) -> Vec<PathBuf> {
    use std::path::Path;
    assert!(memory.len() >= std::mem::size_of::<DROPFILES>());
    let Some(header) = (unsafe { (memory.as_ptr() as *const DROPFILES).as_ref() }) else {
        return Vec::new();
    };
    let offset = header.pFiles as usize;
    assert!(
        header.fWide.as_bool()
            && offset >= std::mem::size_of::<DROPFILES>()
            && offset < memory.len()
    );
    memory[offset..]
        .chunks_exact(2)
        .take_while(|unit| *unit != [0, 0])
        .map(|unit| {
            PathBuf::from(String::from_utf16(&[u16::from_ne_bytes([unit[0], unit[1]])]).unwrap())
        })
        .collect()
}

#[cfg(test)]
mod encoding_tests {
    use super::*;
    #[test]
    fn encodes_unicode_paths_as_utf16_with_double_terminator_in_cf_hdrop() {
        let paths = vec![wide(r"C:\报告\文件 1.txt"), wide(r"D:\photo.jpg")];
        let head = drop_buffer(&paths).unwrap();
        let memory = unsafe { GlobalLock(HGLOBAL(head.0)) };
        assert!(!memory.is_null());
        let size = unsafe { windows::Win32::System::Memory::GlobalSize(HGLOBAL(head.0)) };
        let data = unsafe { std::slice::from_raw_parts(memory as *const u8, size) };
        assert_eq!(
            drop_paths(data),
            vec![
                PathBuf::from(r"C:\报告\文件 1.txt"),
                PathBuf::from(r"D:\photo.jpg")
            ]
        );
        assert!(data.ends_with(&[0, 0, 0, 0]));
        unsafe {
            let _ = GlobalUnlock(HGLOBAL(head.0));
            let _ = windows::Win32::Foundation::GlobalFree(Some(HGLOBAL(head.0)));
        }
    }
    #[test]
    fn own_publish_token_only_suppresses_matching_clipboard_generation() {
        // Independent from the actual OS clipboard in the sender process. This
        // tests token consumption without mutating data on the test machine.
        let before = OWN_WRITE.swap(42, Ordering::SeqCst);
        assert!(is_own_current_write() == (change_count() == 42));
        assert!(!is_own_current_write());
        OWN_WRITE.store(before, Ordering::SeqCst);
    }
}

pub fn capture() -> Result<Vec<PathBuf>, String> {
    Err("Windows 文件拾取尚未接入；请先复制已存入潮汐匣的文件".to_string())
}

struct Medium(STGMEDIUM);
impl Drop for Medium {
    fn drop(&mut self) {
        unsafe {
            Ole::ReleaseStgMedium(&mut self.0);
        }
    }
}

pub fn available() -> bool {
    true
}
pub fn change_count() -> isize {
    unsafe { GetClipboardSequenceNumber() as isize }
}
pub fn has_text_items() -> bool {
    unsafe {
        DataExchange::IsClipboardFormatAvailable(windows::Win32::System::Ole::CF_UNICODETEXT.0 as u32)
            .is_ok()
    }
}
pub fn has_file_items() -> bool {
    let is_file = unsafe { DataExchange::IsClipboardFormatAvailable(CF_HDROP.0 as u32).is_ok() };
    is_file && !is_own_current_write()
}
pub fn read_text() -> Result<Option<String>, &'static str> {
    Ok(None)
}
pub fn write_text(_text: &str) -> Result<(), String> {
    Err("Windows 文本剪贴板尚未接入".into())
}
pub fn clear() -> Result<(), String> {
    Err("Windows 剪贴板清空尚未接入".into())
}

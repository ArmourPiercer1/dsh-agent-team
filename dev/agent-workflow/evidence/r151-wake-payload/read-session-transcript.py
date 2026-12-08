import ctypes, sys
lib = ctypes.CDLL("libzstd.so.1")
lib.ZSTD_createDStream.restype = ctypes.c_void_p
lib.ZSTD_freeDStream.argtypes = [ctypes.c_void_p]
lib.ZSTD_initDStream.argtypes = [ctypes.c_void_p]
lib.ZSTD_initDStream.restype = ctypes.c_size_t
lib.ZSTD_isError.argtypes = [ctypes.c_size_t]
lib.ZSTD_isError.restype = ctypes.c_uint
lib.ZSTD_getErrorName.argtypes = [ctypes.c_size_t]
lib.ZSTD_getErrorName.restype = ctypes.c_char_p

class InBuf(ctypes.Structure):
    _fields_ = [("src", ctypes.c_void_p), ("size", ctypes.c_size_t), ("pos", ctypes.c_size_t)]
class OutBuf(ctypes.Structure):
    _fields_ = [("dst", ctypes.c_void_p), ("size", ctypes.c_size_t), ("pos", ctypes.c_size_t)]

lib.ZSTD_decompressStream.argtypes = [ctypes.c_void_p, ctypes.POINTER(OutBuf), ctypes.POINTER(InBuf)]
lib.ZSTD_decompressStream.restype = ctypes.c_size_t

data = open(sys.argv[1], "rb").read()
src = ctypes.create_string_buffer(data, len(data))
inbuf = InBuf(ctypes.cast(src, ctypes.c_void_p), len(data), 0)
OUT = 1 << 20
dst = ctypes.create_string_buffer(OUT)
outbuf = OutBuf(ctypes.cast(dst, ctypes.c_void_p), OUT, 0)
ds = lib.ZSTD_createDStream()
lib.ZSTD_initDStream(ds)
out = bytearray()
guard = 0
while inbuf.pos < inbuf.size:
    outbuf.pos = 0
    r = lib.ZSTD_decompressStream(ds, ctypes.byref(outbuf), ctypes.byref(inbuf))
    if lib.ZSTD_isError(r):
        sys.stderr.write("error: %s at in=%d\n" % (lib.ZSTD_getErrorName(r).decode(), inbuf.pos))
        break
    out += dst.raw[:outbuf.pos]
    guard += 1
    if guard > 10_000_000:
        break
lib.ZSTD_freeDStream(ds)
sys.stdout.buffer.write(bytes(out))

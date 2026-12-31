/** Read only the peak of the default Windows playback endpoint on a dedicated COM thread. */
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { parentPort, workerData } from 'node:worker_threads'

if (!parentPort || typeof workerData !== 'string' || process.platform !== 'win32') throw Error('Invalid output meter host')
const port = parentPort
const ffi = createRequire(join(workerData, 'package.json'))('koffi') as typeof import('koffi')
const ole = ffi.load('ole32.dll')
const initialize = ole.func('int __stdcall CoInitializeEx(void *, uint32_t)')
const uninitialize = ole.func('void __stdcall CoUninitialize()')
const parseGuid = ole.func('int __stdcall CLSIDFromString(str16, void *)')
const create = ole.func('int __stdcall CoCreateInstance(void *, void *, uint32_t, void *, void *)')
const release = ffi.proto('uint32_t __stdcall DshRelease(void *)')
const getDefault = ffi.proto('int __stdcall DshGetDefaultAudioEndpoint(void *, int, int, void *)')
const activate = ffi.proto('int __stdcall DshActivate(void *, void *, uint32_t, void *, void *)')
const getPeak = ffi.proto('int __stdcall DshGetPeakValue(void *, void *)')
const pointerSize = ffi.sizeof('void *')

function guid(value: string): Buffer {
  const result = Buffer.alloc(16)
  if (parseGuid(value, result) !== 0) throw Error('Invalid COM identifier')
  return result
}

const enumeratorClass = guid('{BCDE0395-E52F-467C-8E3D-C4579291692E}')
const enumeratorInterface = guid('{A95664D2-9614-4F35-A746-DE8DB63617E6}')
const meterInterface = guid('{C02216F6-8C67-4B5B-9D00-D008E73E0064}')

function pointer(slot: Buffer): bigint {
  const value: unknown = ffi.decode(slot, 'void *')
  if (typeof value !== 'bigint' || value === 0n) throw Error('Missing COM interface')
  return value
}

function method(instance: bigint, index: number): bigint {
  const table: bigint = ffi.decode(instance, 'void *')
  return ffi.decode(table, index * pointerSize, 'void *')
}

function dispose(instance: bigint) {
  ffi.call(method(instance, 2), release, instance)
}

function connect(): bigint | undefined {
  const slot = Buffer.alloc(pointerSize)
  if (create(enumeratorClass, null, 1, enumeratorInterface, slot) !== 0) return
  const enumerator = pointer(slot)
  try {
    // IMMDeviceEnumerator.GetDefaultAudioEndpoint(eRender, eMultimedia).
    if (ffi.call(method(enumerator, 4), getDefault, enumerator, 0, 1, slot) !== 0) return
    const endpoint = pointer(slot)
    try {
      if (ffi.call(method(endpoint, 3), activate, endpoint, meterInterface, 23, null, slot) !== 0) return
      return pointer(slot)
    } finally { dispose(endpoint) }
  } finally { dispose(enumerator) }
}

if (initialize(null, 0) < 0) throw Error('Unable to initialize audio meter')
const sample = Buffer.alloc(4)
let meter: bigint | undefined
let peak: bigint | undefined
let last = -1
let reconnectAt = 0
let timer: NodeJS.Timeout | undefined
function close() {
  if (timer) clearTimeout(timer)
  if (meter) dispose(meter)
  meter = undefined
  uninitialize()
  port.close()
}

function tick() {
  const now = Date.now()
  if (now >= reconnectAt) {
    if (meter) dispose(meter)
    meter = undefined
    meter = connect()
    peak = meter ? method(meter, 3) : undefined
    reconnectAt = now + (meter ? 5000 : 2000)
  }
  let level = 0
  if (meter && peak) {
    if (ffi.call(peak, getPeak, meter, sample) !== 0) reconnectAt = 0
    else {
      const value = sample.readFloatLE()
      if (Number.isFinite(value)) level = Math.round(Math.sqrt(Math.max(0, Math.min(1, value))) * 32)
    }
  }
  if (last !== level) port.postMessage(level)
  last = level
  timer = setTimeout(tick, level > 0 ? 50 : meter ? 125 : 2000)
}

port.once('message', close)
tick()

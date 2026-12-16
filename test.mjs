import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import assert from 'node:assert/strict'
import test from 'node:test'

const html=readFileSync(new URL('index.html',import.meta.url),'utf8')
const parser=html.slice(html.indexOf('function exif('),html.indexOf('const encode='))
const inspect=runInNewContext(parser+'\ninspect',{TextDecoder})
// Header fixtures test the scanner only. Browser decoding is a separate check.
const hex=s=>Buffer.from(s.replaceAll(' ',''),'hex')
const jpg='ffc0000b080003000401011100 ffda'
test('detect a GPS directory pointer in little-endian EXIF',()=>{
 const {r}=inspect(hex('ffd8 ffe10022 457869660000 49492a0008000000 0100 25880400010000001a000000 00000000 '+jpg))
 assert.equal(r.gps,true)
})
test('report damaged EXIF',()=>{
 assert.equal(inspect(hex('ffd8 ffe10008 457869660000 '+jpg)).r.partial,true)
})
const png='89504e470d0a1a0a 0000000d 49484452 0000000400000003 0802000000 00000000 '
test('PNG text',()=>assert.equal(inspect(hex(png+'00000003 74455874 610062 00000000')).r.text,true))
test('reject animated PNG',()=>assert.throws(()=>inspect(hex(png+'00000000 6163544c 00000000')),/animated/))
test('WebP with XMP',()=>assert.equal(inspect(hex('52494646 1c000000 57454250 5650384c 05000000 2f00000000 00 584d5020 02000000 6162')).r.XMP,true))
test('reject truncated JPEG',()=>assert.throws(()=>inspect(hex('ffd8 ffe1ffff'))))
test('reject oversized dimensions',()=>assert.throws(()=>inspect(hex(png.replace('00000004','00010000'))),/large/))


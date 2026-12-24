const { COMMENT_CODE, COMMENT_APPID, COMMENT_CLIENTVER, COMMENT_SALT } = require('./server/constants.cjs')

// 上游接口对 userid 类型敏感，把 Authorization 解析出的 userid 统一转成数字
const utilModulePath = require.resolve('kugoumusicapi/util/util.js')
const utilModule = require(utilModulePath)
const parseCookie = utilModule.cookieToJson
const cookieToJson = (cookie) => {
  const data = parseCookie(cookie)
  if (data.userid !== undefined) data.userid = Number(data.userid) || 0
  if (!data.uuid && data.KUGOU_API_GUID) data.uuid = data.KUGOU_API_GUID
  return data
}
require.cache[utilModulePath].exports = { ...utilModule, cookieToJson }

const utilPath = require.resolve('kugoumusicapi/util/index.js')
const util = require(utilPath)
require.cache[utilPath].exports = { ...util, cookieToJson }

// 评论列表接口需要额外带 hash/childrenid，官方模块只传了 mixsongid
const commentPath = require.resolve('kugoumusicapi/module/comment_music.js')
const originalComment = require(commentPath)
require.cache[commentPath].exports = (params, useAxios) =>
  useAxios({
    url: '/mcomment/v1/cmtlist',
    encryptType: 'android',
    method: 'POST',
    params: {
      ver: 6,
      mixsongid: params.mixsongid,
      hash: params.hash,
      childrenid: params.childrenid,
      need_show_image: 1,
      p: params.page || 1,
      pagesize: params.pagesize || 30,
      show_classify: 1,
      show_hotword_list: 1,
      extdata: '0',
      code: COMMENT_CODE,
    },
    cookie: params?.cookie || {},
  })

// 评论发送：概念版参数会被评论服务以 20006 拒绝，改走标准版 appid/盐
const commentSendPath = require.resolve('kugoumusicapi/module/comment_music_send.js')
const originalCommentSend = require(commentSendPath)
const { cryptoMd5 } = require('kugoumusicapi/util/crypto.js')
require.cache[commentSendPath].exports = async (params, useAxios) => {
  const content = `${params.content || ''}`.trim()
  if (!content) {
    return {
      status: 400,
      body: { status: 0, error_code: 400, msg: 'content 不能为空' },
      cookie: [],
      headers: {},
    }
  }
  const cookie = params.cookie || {}
  const userid = Number(params.kugouid || params.userid || cookie.userid || 0)
  const token = params.clienttoken || params.token || cookie.token || ''
  const mid = `${params.mid || cookie.KUGOU_API_MID || ''}`
  const dfid = `${params.dfid || cookie.dfid || '-'}`
  const uuid = `${params.uuid || cookie.uuid || '-'}`
  const clienttime = Number(params.clienttime || Math.floor(Date.now() / 1000))
  const specialId = `${params.special_id || params.childrenid || params.mixsongid || ''}`
  const name = `${params.name || ''}`
  const mixsongid = Number(params.mixsongid || specialId || 0)
  const data = JSON.stringify({ data: { content, album_audio_id: mixsongid } })
  const appid = COMMENT_APPID
  const clientver = COMMENT_CLIENTVER
  const salt = COMMENT_SALT
  const key = cryptoMd5(`${appid}${salt}${clientver}${clienttime}${mid}${data}`)
  return useAxios({
    url: '/index.php',
    method: 'POST',
    params: {
      r: 'commentsv3/add',
      code: COMMENT_CODE,
      childrenid: specialId,
      childrenname: name,
      kugouid: userid,
      ver: 6,
      clienttoken: token,
      token,
      userid,
      appid,
      clientver,
      mid,
      clienttime,
      key,
      uuid,
      dfid,
    },
    data,
    headers: {
      'x-router': 'm.comment.service.kugou.com',
      'Content-Type': 'application/json; charset=UTF-8',
      Cookie: `token=${token}; userid=${userid}; dfid=${dfid}; KUGOU_API_MID=${mid}`,
    },
    cookie,
    clearDefaultParams: true,
    encryptType: 'android',
  })
}

// 删除评论同样需要概念版签名
const commentDelPath = require.resolve('kugoumusicapi/module/comment_music_del.js')
const originalCommentDel = require(commentDelPath)
const { buildCommentDelConfig } = require('kugoumusicapi/module/_comment')
require.cache[commentDelPath].exports = (params, useAxios) => {
  const cid = params.cid || params.comment_id
  if (!cid) {
    return {
      status: 400,
      body: { status: 0, error_code: 400, msg: 'cid 不能为空' },
      cookie: [],
      headers: {},
    }
  }
  const specialId = `${params.special_id || params.childrenid || params.mixsongid || ''}`
  const config = buildCommentDelConfig(
    { ...params, special_id: specialId, cid, mixsongid: params.mixsongid },
    COMMENT_CODE
  )
  return useAxios(config)
}

// 歌词搜索改走旧版 /search，新版 /v1/search 需要额外签名，现在会返回空
const lyricSearchPath = require.resolve('kugoumusicapi/module/search_lyric.js')
const originalLyricSearch = require(lyricSearchPath)
require.cache[lyricSearchPath].exports = (params, useAxios) =>
  useAxios({
    baseURL: 'https://lyrics.kugou.com',
    url: '/search',
    method: 'GET',
    params: {
      ver: 1,
      man: 'yes',
      client: 'pc',
      keyword: params?.keywords || '',
      duration: params?.duration || 0,
      hash: params?.hash || '',
    },
    cookie: params?.cookie || {},
    headers: { 'User-Agent': 'Mozilla/5.0' },
    clearDefaultParams: true,
    notSignature: true,
  })

// 启动冒烟校验：确认上游补丁全部生效，避免升级依赖后静默失效
function verifyPatches() {
  const checks = [
    ['cookieToJson', require(utilPath).cookieToJson !== parseCookie],
    ['comment_music', typeof require.cache[commentPath].exports === 'function' && require.cache[commentPath].exports !== originalComment],
    ['comment_music_send', typeof require.cache[commentSendPath].exports === 'function' && require.cache[commentSendPath].exports !== originalCommentSend],
    ['comment_music_del', typeof require.cache[commentDelPath].exports === 'function' && require.cache[commentDelPath].exports !== originalCommentDel],
    ['search_lyric', typeof require.cache[lyricSearchPath].exports === 'function' && require.cache[lyricSearchPath].exports !== originalLyricSearch],
  ]
  const failed = checks.filter(([, ok]) => !ok).map(([name]) => name)
  if (failed.length) throw new Error(`[patch] 上游补丁校验失败: ${failed.join(', ')}`)
  console.log(`[patch] verified ${checks.length} upstream patches`)
}
verifyPatches()

// 媒体下载代理：前端通过同源 /media 下载音频做离线缓存，避免 CDN 跨域限制
const http = require('node:http')
const https = require('node:https')

const MEDIA_PORT = Number(process.env.MEDIA_PORT || 3001)
const MEDIA_HOST = process.env.MEDIA_HOST || '127.0.0.1'
const UPSTREAM_TIMEOUT = Number(process.env.UPSTREAM_TIMEOUT || 60000)
const MEDIA_IDLE_TIMEOUT = Number(process.env.MEDIA_IDLE_TIMEOUT || 60000)
const MAX_ACTIVE_MEDIA = Number(process.env.MEDIA_MAX_ACTIVE || 16)
const MAX_MEDIA_BYTES = Number(process.env.MEDIA_MAX_BYTES || 200 * 1024 * 1024)
let activeMedia = 0

function isAllowedHost(url) {
  const host = url.hostname
  const portOk = !url.port || url.port === '80' || url.port === '443'
  return (
    portOk &&
    (url.protocol === 'https:' || url.protocol === 'http:') &&
    (host === 'kugou.com' ||
      host.endsWith('.kugou.com') ||
      host === 'kgimg.com' ||
      host.endsWith('.kgimg.com'))
  )
}

function requestMedia(url, headers, depth = 0, onRequest = () => {}) {
  return new Promise((resolve, reject) => {
    const client = url.protocol === 'https:' ? https : http
    const req = client.get(url, { headers, timeout: UPSTREAM_TIMEOUT }, (res) => {
      const location = res.headers.location
      if (location && [301, 302, 303, 307, 308].includes(res.statusCode) && depth < 3) {
        res.resume()
        let next
        try {
          next = new URL(location, url)
        } catch {
          reject(new Error('bad redirect'))
          return
        }
        if (!isAllowedHost(next)) {
          reject(new Error('redirect host not allowed'))
          return
        }
        resolve(requestMedia(next, headers, depth + 1, onRequest))
        return
      }
      resolve({ res, req })
    })
    onRequest(req)
    req.on('timeout', () => req.destroy(new Error('upstream timeout')))
    req.on('error', reject)
  })
}

http
  .createServer((req, res) => {
    if (req.method === 'OPTIONS') {
      res.statusCode = 204
      res.end()
      return
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.statusCode = 405
      res.end('method not allowed')
      return
    }
    if (activeMedia >= MAX_ACTIVE_MEDIA) {
      res.statusCode = 503
      res.end('too many requests')
      return
    }

    const startedAt = Date.now()
    activeMedia += 1
    let released = false
    const release = () => {
      if (released) return
      released = true
      activeMedia -= 1
    }
    res.on('close', release)
    res.on('finish', release)

    let requestUrl
    try {
      requestUrl = new URL(req.url, 'http://127.0.0.1')
    } catch {
      res.statusCode = 400
      res.end('bad request')
      return
    }
    const target = requestUrl.searchParams.get('url')
    if (!target) {
      res.statusCode = 400
      res.end('missing url')
      return
    }

    let parsed
    try {
      parsed = new URL(target)
    } catch {
      res.statusCode = 400
      res.end('bad url')
      return
    }

    if (!isAllowedHost(parsed)) {
      res.statusCode = 403
      res.end('host not allowed')
      return
    }

    const headers = { 'User-Agent': 'Mozilla/5.0' }
    if (req.headers.range) headers.Range = req.headers.range

    const fail = (status, message, error) => {
      if (!res.headersSent) {
        res.statusCode = status
        res.end(message)
      } else {
        res.destroy()
      }
      console.log(
        `[media] ${req.method} ${parsed.hostname} ${status} ${Date.now() - startedAt}ms${error ? ` ${error}` : ''}`
      )
    }

    let clientClosed = false
    let activeUpstreamReq = null
    res.on('close', () => {
      clientClosed = true
      if (activeUpstreamReq) activeUpstreamReq.destroy()
    })

    requestMedia(parsed, headers, 0, (upstreamRequest) => {
      activeUpstreamReq = upstreamRequest
      if (clientClosed) upstreamRequest.destroy()
    })
      .then(({ res: upstreamRes, req: upstreamReq }) => {
        if (clientClosed) {
          upstreamRes.resume()
          upstreamReq.destroy()
          return
        }
        const contentLength = Number(upstreamRes.headers['content-length'] || 0)
        if (contentLength > MAX_MEDIA_BYTES) {
          upstreamRes.resume()
          upstreamReq.destroy()
          fail(413, 'response too large')
          return
        }
        const contentType = upstreamRes.headers['content-type'] || 'audio/mpeg'
        const isImage = contentType.startsWith('image/')
        res.writeHead(upstreamRes.statusCode || 200, {
          'Content-Type': contentType,
          'Accept-Ranges': 'bytes',
          'Cache-Control': isImage ? 'public, max-age=86400' : 'no-store',
          ...(upstreamRes.headers['content-length']
            ? { 'Content-Length': upstreamRes.headers['content-length'] }
            : {}),
          ...(upstreamRes.headers['content-range']
            ? { 'Content-Range': upstreamRes.headers['content-range'] }
            : {}),
        })
        if (req.method === 'HEAD') {
          upstreamRes.resume()
          upstreamReq.destroy()
          res.end()
          return
        }
        let received = 0
        let settled = false
        let idleTimer = null
        const clearIdle = () => {
          if (idleTimer) {
            clearTimeout(idleTimer)
            idleTimer = null
          }
        }
        const armIdle = () => {
          clearIdle()
          idleTimer = setTimeout(() => {
            if (settled) return
            settled = true
            console.log(
              `[media] ${req.method} ${parsed.hostname} idle timeout ${received}B ${Date.now() - startedAt}ms`
            )
            upstreamRes.destroy()
            upstreamReq.destroy()
            fail(504, 'upstream stalled')
          }, MEDIA_IDLE_TIMEOUT)
        }
        armIdle()
        upstreamRes.on('data', (chunk) => {
          armIdle()
          received += chunk.length
          if (received > MAX_MEDIA_BYTES) {
            settled = true
            clearIdle()
            upstreamRes.destroy()
            upstreamReq.destroy()
            res.destroy()
          }
        })
        upstreamRes.on('error', () => {
          settled = true
          clearIdle()
          res.destroy()
        })
        upstreamReq.on('error', () => {
          clearIdle()
          res.destroy()
        })
        upstreamRes.on('end', () => {
          settled = true
          clearIdle()
          console.log(
            `[media] ${req.method} ${parsed.hostname} ${res.statusCode} ${received}B ${Date.now() - startedAt}ms`
          )
        })
        upstreamRes.on('close', clearIdle)
        upstreamRes.pipe(res)
        res.on('close', () => {
          clearIdle()
          upstreamReq.destroy()
        })
      })
      .catch((error) => {
        fail(502, error.message || 'proxy error', error.message)
      })
  })
  .listen(MEDIA_PORT, MEDIA_HOST, () => {
    console.log(`[media] proxy running on http://${MEDIA_HOST}:${MEDIA_PORT}`)
  })

// 脱敏日志查询参数，避免 userid/token 等个人信息落盘
function redactLogArg(arg) {
  if (typeof arg !== 'string') return arg
  return arg.replace(/([?&](?:userid|token|t1|keywords)=)[^&\s]+/gi, '$1***')
}
for (const method of ['log', 'warn', 'error']) {
  const original = console[method].bind(console)
  console[method] = (...args) => original(...args.map(redactLogArg))
}

// 以概念版(lite)模式启动 KuGouMusicApi
process.env.platform = 'lite'
require('kugoumusicapi').startService()

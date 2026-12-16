import { BASE_URL } from '../config'

/**
 * 通用请求：与 Web 版 store.ts 里的 request 行为一致。
 * 后端约定响应体为 { ok: true, ... }，ok 不为 true 或 HTTP 非 2xx 时抛出 message。
 * body 传对象即可，uni.request 会按 header 的 Content-Type 序列化为 JSON。
 */
export function request(path, { method = 'GET', body } = {}) {
  return new Promise((resolve, reject) => {
    uni.request({
      url: `${BASE_URL}${path}`,
      method,
      data: body,
      header: { 'Content-Type': 'application/json' },
      timeout: 60000,
      success: (res) => {
        const payload = res.data
        const ok = !!payload && typeof payload === 'object' && payload.ok === true
        const httpOk = res.statusCode >= 200 && res.statusCode < 300
        if (httpOk && ok) {
          resolve(payload)
          return
        }
        const message =
          payload && typeof payload === 'object' ? payload.message : undefined
        reject(new Error(message || `请求失败（HTTP ${res.statusCode}）`))
      },
      fail: (error) => {
        reject(new Error(error && error.errMsg ? error.errMsg : '网络请求失败，请确认服务已启动'))
      },
    })
  })
}

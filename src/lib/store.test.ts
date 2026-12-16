import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { reset, setStoreAccountScope, homeworkStore, bookStore } from './store'

/** store 缓存命名空间、If-Match 与分页契约（任务 8.5 / 8.10 / 8.11） */
describe('store', () => {
  const fetchMock = vi.fn()

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock)
    // localStorage 在 node 环境缺失，store 内部已按不可用处理
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    fetchMock.mockReset()
  })

  const okJson = (body: unknown) =>
    new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })

  test('refreshDate 使用窗口=当天、limit=100 的分页查询（任务 8.10）', async () => {
    fetchMock.mockResolvedValue(okJson({ ok: true, items: [], hasMore: false }))
    await homeworkStore.refreshDate('book1', '2026-12-17')
    const [url] = fetchMock.mock.calls[0] as [string]
    expect(url).toBe('/api/homework?bookId=book1&from=2026-12-17&to=2026-12-17&limit=100')
  })

  test('patch 自动携带缓存版本作为 If-Match，成功后刷新归属日期缓存', async () => {
    // 预置缓存：版本 3
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/homework/hw1') {
        return okJson({
          ok: true,
          item: { id: 'hw1', version: 3, date: '2026-12-17', subject: '数学', title: '口算', status: 'todo', bookId: 'book1' },
        })
      }
      if (url.startsWith('/api/homework?bookId=book1')) {
        return okJson({ ok: true, items: [], hasMore: false })
      }
      if (url === '/api/homework/dates?bookId=book1') {
        return okJson({ ok: true, dates: [] })
      }
      throw new Error(`unexpected ${url}`)
    })
    await homeworkStore.refreshById('hw1')

    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/api/homework/hw1' && init?.method === 'PATCH') {
        expect((init.headers as Record<string, string>)['If-Match']).toBe('3')
        return okJson({
          ok: true,
          item: { id: 'hw1', version: 4, date: '2026-12-17', subject: '数学', title: '新标题', status: 'doing', bookId: 'book1', startedAt: 1 },
        })
      }
      if (url === '/api/homework/hw1') {
        return okJson({
          ok: true,
          item: { id: 'hw1', version: 3, date: '2026-12-17', subject: '数学', title: '口算', status: 'todo', bookId: 'book1' },
        })
      }
      if (url.startsWith('/api/homework?bookId=book1')) {
        return okJson({
          ok: true,
          items: [{ id: 'hw1', version: 3, date: '2026-12-17', subject: '数学', title: '口算', status: 'todo', bookId: 'book1' }],
          hasMore: false,
        })
      }
      if (url === '/api/homework/dates?bookId=book1') return okJson({ ok: true, dates: [] })
      throw new Error(`unexpected ${url} ${init?.method}`)
    })
    const updated = await homeworkStore.patch('hw1', { title: '新标题' })
    expect(updated.version).toBe(4)
    expect(updated.title).toBe('新标题')
  })

  test('版本冲突 412 转为可读错误信息', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/homework/hw1') {
        return okJson({
          ok: true,
          item: { id: 'hw1', version: 3, date: '2026-12-17', subject: '数学', title: '口算', status: 'todo', bookId: 'book1' },
        })
      }
      if (url.startsWith('/api/homework?bookId=book1')) return okJson({ ok: true, items: [], hasMore: false })
      if (url === '/api/homework/dates?bookId=book1') return okJson({ ok: true, dates: [] })
      throw new Error(`unexpected ${url}`)
    })
    await homeworkStore.refreshById('hw1')
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ ok: false, error: { code: 'version_conflict', message: '已被修改' } }), { status: 412 }),
    )
    await expect(homeworkStore.patch('hw1', { title: 'x' })).rejects.toThrow('刷新后重试')
  })

  test('账号命名空间：切换账号重置缓存，本地键按账号隔离（任务 8.5）', () => {
    // node 环境无 localStorage：注入最小实现验证键名
    const backing = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => backing.get(key) ?? null,
      setItem: (key: string, value: string) => backing.set(key, value),
      removeItem: (key: string) => backing.delete(key),
    })
    setStoreAccountScope('acc1')
    bookStore.select('book_1')
    expect(backing.get('hw_current_book:acc1')).toBe('book_1')
    expect(backing.has('hw_current_book')).toBe(false)
    // 换账号：缓存与选择清空，且不读到 acc1 的选择
    setStoreAccountScope('acc2')
    expect(bookStore.getCurrentId()).toBe('')
    expect(backing.get('hw_current_book:acc2')).toBeUndefined()
    reset()
    expect(bookStore.getAll()).toEqual([])
    vi.unstubAllGlobals()
  })
})

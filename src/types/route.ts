/** 前台页面路由类型（hash 路由），路由实现见 lib/router.ts */

/** 页面路由定义：
 *   #/                     首页（聊天 + 作业看板）
 *   #/homework/:id         作业详情页
 * 未来新增页面只需扩展 Route 联合类型与 parseRoute
 */
export type Route = { name: 'home' } | { name: 'homeworkDetail'; id: string }

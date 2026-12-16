/**
 * 跨页共享的界面状态：看板选中的日期。
 * Web 版里聊天与看板在同一页共享 dateKey；
 * 小程序端拆成两个 tab 后，Agent 的「当前日期」跟随着看板选中日期。
 */
import { reactive } from 'vue'
import { todayKey } from '../utils/date'

export const uiState = reactive({
  dateKey: todayKey(),
})

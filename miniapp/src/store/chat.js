/**
 * 聊天与会话共享状态：AI 小管家 tab 负责对话，
 * 作业看板上的手动操作也会以「助手消息」写进同一份记录，两边共享。
 */
import { reactive } from 'vue'
import { uid } from '../utils/format'

export const chatState = reactive({
  messages: [
    {
      id: uid('msg'),
      role: 'assistant',
      content:
        '你好，我是作业小管家 👋\n用一句话告诉我孩子的作业情况，比如「数学口算写完了，用了 25 分钟」，我就帮你记到看板选中的作业本上；也可以拍下作业照片，我来识别记录。',
    },
  ],
  /** 是否有进行中的 AI 请求 */
  busy: false,
})

export function pushMessage(message) {
  chatState.messages.push({ id: uid('msg'), ...message })
}

/** 看板手动按钮复用同一套工具执行后，把结果写进会话（与 Web 版行为一致） */
export function pushActionResult(trace) {
  chatState.messages.push({
    id: uid('msg'),
    role: 'assistant',
    content: trace.summary,
    trace: [trace],
    mode: 'manual',
  })
}

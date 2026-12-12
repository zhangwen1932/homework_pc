import type { AgentRunResult, ToolContext, ToolTraceItem } from '../types'
import { formatDateLabel } from './date'
import { chatWithTools, getLlmStatus } from './llm'
import type { LlmContentPart, LlmMessage } from '../types/llm'
import { executeTool, toolSchemas } from './tools'

const MAX_ROUNDS = 6

function systemPrompt(ctx: ToolContext): string {
  return [
    '你是「作业小管家」，一个帮家长记录孩子作业的 AI Agent。',
    '',
    `当前日期：${ctx.date}（${formatDateLabel(ctx.date)}）`,
    `当前作业本：${ctx.bookName ?? '默认作业本'}（作业按孩子分本，一本对应一个孩子；工具的读写都发生在当前选中的这本上，家长切换本子后自动跟随）`,
    '',
    '工作规则：',
    '1. 用户用自然语言描述作业情况时，先决定要调用哪些工具，然后调用工具，不要凭空编造作业内容。',
    '2. 不确定存在哪些作业时，先用 list_homework 查询当天清单，再决定是更新还是新增。',
    '3. 日期默认使用"当前日期"，只有用户明确说"明天/昨天/后天"等才换算成对应日期。',
    '4. 一句话里包含多件事时，可以一次调用多个工具，例如同时把数学标记完成、新增语文作文。',
    '5. 工具执行完后，用简洁自然的中文汇报做了什么，并说明当天还剩几项作业；不要复述 JSON，也不要输出工具名。',
    '6. 与记录作业无关的问题，礼貌地把话题拉回来，并给一句示例说法。',
    '',
    '图片识别规则：',
    '1. 用户上传图片（常见为黑板/作业登记表照片）时，先仔细读图，再逐科调用 add_homework 记录，不要遗漏科目。',
    '2. 图中"XX回:"（"XX回"、"XX作业"等同理）代表一个科目的作业区块，其下的每行内容就是该科目的作业条目，例如"科回"下的内容是科学作业、"数回"下是数学作业、"语回"下是语文作业、"英回"下是英语作业、"社回"下是社会作业。',
    '3. 识别时把每行作业整理成一条简短清晰的作业内容（保留页码/题号等关键信息），一个科目有多行就逐条新增；字迹潦草看不清的内容用"（看不清）"标注并如实说明。',
    '4. 图片里出现"今天交/后天交"等信息时，在 note 里注明；无法辨认归属科目的内容不要编造。',
    '',
    '作业点评规则（家长上传孩子写完的作业照片要求点评时）：',
    '1. 先调用 list_homework 拿到当天作业清单，再仔细读图，把照片内容与清单里的作业逐项匹配（按学科、题目内容判断）。',
    '2. 一张照片可能包含一科或多科作业；无法对应清单中任何一项时如实说明，不要硬匹配、不要编造。',
    '3. 对每个匹配到的作业，从正确性、书写规范、卷面整洁、完成度等角度评价，然后调用 review_homework 写入：comment 为 2~3 句评语（先肯定亮点再指出问题），suggestion 为 1~2 条具体可操作的改进建议。',
    '4. 点评每个作业时，同时从照片里找出写错的内容，调用 save_mistakes 积累进错题本（id 传该作业的 id）：语文、英语积累易错词（type=word，如写错/混用的字词）和易错题（type=problem），数学只积累易错题；每条带 note 说明错在哪里或正确写法，照片里没有明显错误时不调用。',
    '5. 点评完成后，用简短自然的中文汇总：识别到了哪些作业、主要问题与最重要的改进建议；不要输出 JSON 或工具名。',
  ].join('\n')
}

async function runLlmAgent(
  input: string,
  ctx: ToolContext,
  images: string | string[] | undefined,
  signal?: AbortSignal,
): Promise<AgentRunResult> {
  /** 有图片时用多模态内容段（文字 + 图片 URL 列表，支持多张照片），其余保持纯文本 */
  const imageList = Array.isArray(images) ? images : images ? [images] : []
  const userContent: string | LlmContentPart[] = imageList.length
    ? [
        { type: 'text', text: input },
        ...imageList.map((url) => ({ type: 'image_url' as const, image_url: { url } })),
      ]
    : input
  const messages: LlmMessage[] = [
    { role: 'system', content: systemPrompt(ctx) },
    { role: 'user', content: userContent },
  ]
  const trace: ToolTraceItem[] = []
  let lastContent = ''

  for (let round = 0; round < MAX_ROUNDS; round += 1) {
    const reply = await chatWithTools(messages, toolSchemas, signal)
    lastContent = reply.content || lastContent

    if (!reply.toolCalls.length) {
      return { reply: reply.content.trim() || lastContent || '处理完成。', trace, mode: 'llm' }
    }

    messages.push({ role: 'assistant', content: reply.content || null, tool_calls: reply.toolCalls })

    for (const call of reply.toolCalls) {
      let args: unknown = {}
      try {
        args = JSON.parse(call.function.arguments || '{}')
      } catch {
        args = {}
      }
      const item = await executeTool(call.function.name, args, ctx)
      trace.push(item)
      messages.push({
        role: 'tool',
        tool_call_id: call.id,
        content: JSON.stringify({ ok: item.ok, summary: item.summary, data: item.data }),
      })
    }
  }

  return { reply: lastContent || '已经帮你更新完了。', trace, mode: 'llm' }
}

/** 必须配置 API Key 才能使用 AI Agent；未配置或调用失败时直接给出提示，不再降级本地模拟 */
export async function runAgent(
  input: string,
  ctx: ToolContext,
  images?: string | string[],
  signal?: AbortSignal,
): Promise<AgentRunResult> {
  const status = await getLlmStatus()

  if (!status.configured) {
    return {
      reply:
        '当前未配置模型 API Key，AI 对话暂不可用。\n请打开右上角「家长端」，在「模型配置」里填写 API Key 并保存，然后回到这里重新发送。',
      trace: [],
      mode: 'none',
    }
  }

  try {
    return await runLlmAgent(input, ctx, images, signal)
  } catch (error) {
    // 用户主动停止的请求不算模型失败，向上抛出让调用方区分处理
    if (signal?.aborted) throw error
    const reason = error instanceof Error ? error.message : String(error)
    return {
      reply: `模型调用失败：${reason}\n请检查家长端中的模型配置（API Key / 接口地址 / 模型名称）后重试。`,
      trace: [],
      mode: 'llm',
      tone: 'error',
    }
  }
}

<template>
  <view class="page">
    <!-- 顶部说明 + 模型状态 -->
    <view class="head">
      <view class="head-text">
        <text class="head-title">和作业小管家说</text>
        <text class="head-sub">像聊天一样说作业，小管家帮你记到看板选中的作业本</text>
      </view>
      <text class="mode-tag" :class="statusConfigured ? 'mode-ok' : 'mode-warn'">
        {{ statusConfigured ? `真实模型 · ${statusModel}` : '未配置 API Key' }}
      </text>
    </view>

    <view v-if="!statusConfigured && statusLoaded" class="setup-alert">
      <text class="setup-title">当前未配置模型 API Key，AI 对话暂不可用</text>
      <text class="setup-desc">请在家长端（Web 端）的「模型配置」里填写 API Key 并保存，然后回到这里重新发送。</text>
    </view>

    <!-- 消息列表 -->
    <scroll-view class="chat-list" scroll-y :scroll-into-view="scrollInto" scroll-with-animation>
      <view
        v-for="message in chatState.messages"
        :id="`msg-${message.id}`"
        :key="message.id"
        class="bubble-row"
        :class="message.role === 'user' ? 'is-user' : 'is-agent'"
      >
        <view class="bubble" :class="{ 'is-error': message.tone === 'error' }">
          <image
            v-if="message.image"
            class="bubble-image"
            :src="message.image"
            mode="widthFix"
            @tap="previewImage(message.image)"
          />
          <text class="bubble-text">{{ message.content }}</text>
          <view
            v-if="message.retryText !== undefined"
            class="retry-btn"
            :class="{ disabled: chatState.busy }"
            @tap="onRetry(message)"
          >↻ 重试</view>
          <view v-if="message.trace && message.trace.length" class="trace">
            <view class="trace-title">
              <text class="trace-dot" />
              <text>{{ message.mode === 'manual' ? '看板操作已同步记录' : '小管家帮你做的事' }}</text>
            </view>
            <view
              v-for="step in message.trace"
              :key="step.id"
              class="trace-step"
              :class="step.ok ? 'is-ok' : 'is-fail'"
            >
              <text class="trace-icon">{{ step.ok ? '✓' : '!' }}</text>
              <text class="trace-summary">{{ step.summary }}</text>
            </view>
          </view>
        </view>
      </view>
      <view v-if="chatState.busy" class="bubble-row is-agent">
        <view class="bubble">
          <view class="bubble-text typing-row">
            <view class="typing"><text /><text /><text /></view>
            <text>小管家正在记录…</text>
          </view>
        </view>
      </view>
      <view class="list-bottom" />
    </scroll-view>

    <!-- 示例 -->
    <scroll-view class="examples" scroll-x :show-scrollbar="false">
      <view class="examples-inner">
        <view
          v-for="example in EXAMPLES"
          :key="example"
          class="example-tag"
          @tap="onExample(example)"
        >{{ example }}</view>
      </view>
    </scroll-view>

    <!-- 输入区 -->
    <view class="composer">
      <view v-if="pendingImage" class="image-preview">
        <image class="image-preview-img" :src="pendingImage" mode="aspectFill" />
        <view class="image-preview-remove" @tap="pendingImage = ''">×</view>
      </view>
      <textarea
        v-model="draft"
        class="composer-input"
        :disabled="chatState.busy"
        :maxlength="-1"
        auto-height
        placeholder="例如：数学口算题卡写完了，用了 25 分钟；也可以拍下作业黑板上传"
      />
      <view class="composer-actions">
        <view class="composer-btn" :class="{ disabled: chatState.busy || picking }" @tap="onPickImage">传图</view>
        <view v-if="chatState.busy" class="composer-btn composer-stop" @tap="onStop">停止</view>
        <view
          v-else
          class="composer-btn composer-send"
          :class="{ disabled: !draft.trim() && !pendingImage }"
          @tap="submit"
        >发送</view>
      </view>
    </view>

    <!-- 自定义底部导航 -->
    <tab-bar current="chat" />
  </view>
</template>

<script setup>
import { computed, ref } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { runAgent } from '../../agent/agent'
import { createAbortHandle, getLlmStatus } from '../../agent/llm'
import TabBar from '../../components/tab-bar/tab-bar.vue'
import { chatState, pushMessage } from '../../store/chat'
import { state } from '../../store'
import { uiState } from '../../store/ui'
import { pickImages } from '../../utils/image'

const EXAMPLES = [
  '数学口算题卡写完了，用了 25 分钟',
  '明天有英语单词听写，预计 15 分钟',
  '语文还有一篇作文',
  '今天作业完成得怎么样？',
]

const draft = ref('')
const pendingImage = ref('')
const picking = ref(false)
/** 模型配置状态（家长端维护，这里只读展示） */
const statusLoaded = ref(false)
const statusConfigured = ref(false)
const statusModel = ref('')

onShow(() => {
  getLlmStatus()
    .then((status) => {
      statusConfigured.value = !!status.configured
      statusModel.value = status.model ?? ''
      statusLoaded.value = true
    })
    .catch(() => {})
})

/** 有新消息时滚动到底部 */
const scrollInto = computed(() => {
  const last = chatState.messages[chatState.messages.length - 1]
  return last ? `msg-${last.id}` : ''
})

function previewImage(url) {
  uni.previewImage({ urls: [url] })
}

/** 选图并压缩成 data URL，作为待发送图片 */
async function onPickImage() {
  if (chatState.busy || picking.value) return
  picking.value = true
  try {
    const [image] = await pickImages(1)
    if (image) pendingImage.value = image
  } catch (error) {
    uni.showToast({ title: error.message || '选图失败', icon: 'none' })
  } finally {
    picking.value = false
  }
}

function submit() {
  const text = draft.value.trim()
  if ((!text && !pendingImage.value) || chatState.busy) return
  // 有图没字时用默认指令，让模型直接识别并记录图片里的作业
  handleSend(text || '请识别图片中各科作业的内容并记录', pendingImage.value)
  draft.value = ''
  pendingImage.value = ''
}

function onExample(example) {
  if (chatState.busy) return
  handleSend(example, '')
}

function onRetry(message) {
  if (chatState.busy) return
  handleSend(message.retryText, message.retryImage)
}

/** 当前进行中请求的停止句柄，用于「停止」按钮中止误发的请求 */
let abortHandle = null

async function handleSend(text, image) {
  pushMessage({ role: 'user', content: text, image: image || undefined })
  chatState.busy = true
  abortHandle = createAbortHandle()
  try {
    const result = await runAgent(
      text,
      { date: uiState.dateKey, bookId: state.currentBookId, bookName: bookName() },
      image || undefined,
      abortHandle,
    )
    pushMessage({
      role: 'assistant',
      content: result.reply,
      trace: result.trace,
      mode: result.mode,
      tone: result.tone === 'error' ? 'error' : undefined,
      retryText: result.tone === 'error' ? text : undefined,
      retryImage: result.tone === 'error' ? image || undefined : undefined,
    })
  } catch (error) {
    if (abortHandle && abortHandle.aborted) {
      // 用户主动停止：不算失败，保留重试入口方便误点后一键重发
      pushMessage({ role: 'assistant', content: '已停止本次请求。', tone: 'normal', retryText: text, retryImage: image || undefined })
    } else {
      pushMessage({
        role: 'assistant',
        content: `出错了：${error instanceof Error ? error.message : String(error)}`,
        tone: 'error',
        retryText: text,
        retryImage: image || undefined,
      })
    }
  } finally {
    abortHandle = null
    chatState.busy = false
  }
}

function onStop() {
  if (abortHandle) abortHandle.abort()
}

function bookName() {
  return state.books.find((book) => book.id === state.currentBookId)?.name
}
</script>

<style scoped>
.page {
  height: 100vh;
  display: flex;
  flex-direction: column;
  /* 底部留出自定义 tabBar 的高度 + 安全区，避免输入框被遮挡 */
  padding: 20rpx 24rpx calc(140rpx + env(safe-area-inset-bottom));
  box-sizing: border-box;
}
.head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16rpx;
  background: #fff;
  border-radius: 20rpx;
  padding: 24rpx;
  box-shadow: 0 2rpx 12rpx rgba(31, 41, 55, 0.06);
}
.head-text {
  display: flex;
  flex-direction: column;
  gap: 8rpx;
}
.head-title {
  font-size: 30rpx;
  font-weight: 700;
  color: #111827;
}
.head-sub {
  font-size: 22rpx;
  color: #9ca3af;
}
.mode-tag {
  font-size: 20rpx;
  border-radius: 8rpx;
  padding: 8rpx 14rpx;
  flex-shrink: 0;
}
.mode-ok {
  background: #dcfce7;
  color: #15803d;
}
.mode-warn {
  background: #fef3c7;
  color: #b45309;
}
.setup-alert {
  margin-top: 16rpx;
  background: #fffbeb;
  border: 1rpx solid #fde68a;
  border-radius: 16rpx;
  padding: 20rpx;
  display: flex;
  flex-direction: column;
  gap: 8rpx;
}
.setup-title {
  font-size: 24rpx;
  font-weight: 600;
  color: #b45309;
}
.setup-desc {
  font-size: 22rpx;
  color: #92400e;
  line-height: 1.6;
}

.chat-list {
  flex: 1;
  min-height: 0;
  margin-top: 16rpx;
}
.bubble-row {
  display: flex;
  margin-bottom: 20rpx;
}
.bubble-row.is-user {
  justify-content: flex-end;
}
.bubble-row.is-agent .bubble {
  background: #fff;
}
.bubble-row.is-user .bubble {
  background: #6366f1;
}
.bubble {
  max-width: 84%;
  border-radius: 20rpx;
  padding: 20rpx;
  box-shadow: 0 2rpx 12rpx rgba(31, 41, 55, 0.06);
}
.bubble.is-error {
  background: #fef2f2;
  border: 1rpx solid #fecaca;
}
.bubble-image {
  width: 320rpx;
  border-radius: 12rpx;
  margin-bottom: 12rpx;
}
.bubble-text {
  font-size: 26rpx;
  line-height: 1.6;
  color: #111827;
  white-space: pre-wrap;
  word-break: break-all;
}
.is-user .bubble-text {
  color: #fff;
}
.is-error .bubble-text {
  color: #b91c1c;
}
.retry-btn {
  display: inline-block;
  margin-top: 14rpx;
  font-size: 22rpx;
  color: #6366f1;
  background: #eef2ff;
  border-radius: 10rpx;
  padding: 10rpx 20rpx;
}
.retry-btn.disabled {
  opacity: 0.5;
}
.typing-row {
  display: flex;
  align-items: center;
  gap: 12rpx;
  color: #6b7280;
}
.typing {
  display: flex;
  gap: 8rpx;
}
.typing text {
  width: 12rpx;
  height: 12rpx;
  border-radius: 50%;
  background: #c7d2fe;
  animation: typing-bounce 1.2s infinite ease-in-out;
}
.typing text:nth-child(2) {
  animation-delay: 0.15s;
}
.typing text:nth-child(3) {
  animation-delay: 0.3s;
}
@keyframes typing-bounce {
  0%,
  60%,
  100% {
    transform: translateY(0);
  }
  30% {
    transform: translateY(-8rpx);
  }
}
.list-bottom {
  height: 8rpx;
}

.trace {
  margin-top: 16rpx;
  background: #f9fafb;
  border-radius: 12rpx;
  padding: 16rpx;
}
.trace-title {
  display: flex;
  align-items: center;
  gap: 10rpx;
  font-size: 22rpx;
  font-weight: 600;
  color: #6b7280;
}
.trace-dot {
  width: 12rpx;
  height: 12rpx;
  border-radius: 50%;
  background: #6366f1;
}
.trace-step {
  display: flex;
  align-items: flex-start;
  gap: 10rpx;
  margin-top: 12rpx;
}
.trace-icon {
  font-size: 20rpx;
  line-height: 1;
  padding: 6rpx 10rpx;
  border-radius: 50%;
  flex-shrink: 0;
  margin-top: 2rpx;
}
.is-ok .trace-icon {
  background: #dcfce7;
  color: #15803d;
}
.is-fail .trace-icon {
  background: #fee2e2;
  color: #b91c1c;
}
.trace-summary {
  font-size: 22rpx;
  color: #374151;
  line-height: 1.5;
  word-break: break-all;
}

.examples {
  margin-top: 8rpx;
  white-space: nowrap;
  flex-shrink: 0;
}
.examples-inner {
  display: flex;
  flex-direction: row;
  gap: 12rpx;
}
.example-tag {
  display: inline-block;
  font-size: 22rpx;
  color: #4f46e5;
  background: #eef2ff;
  border: 1rpx solid #c7d2fe;
  border-radius: 999rpx;
  padding: 10rpx 22rpx;
}
.example-tag:active {
  opacity: 0.75;
}

.composer {
  margin-top: 16rpx;
  background: #fff;
  border-radius: 20rpx;
  padding: 20rpx;
  box-shadow: 0 2rpx 12rpx rgba(31, 41, 55, 0.06);
  flex-shrink: 0;
}
.image-preview {
  position: relative;
  display: inline-block;
  margin-bottom: 14rpx;
}
.image-preview-img {
  width: 160rpx;
  height: 160rpx;
  border-radius: 12rpx;
  background: #f3f4f6;
}
.image-preview-remove {
  position: absolute;
  top: -12rpx;
  right: -12rpx;
  width: 40rpx;
  height: 40rpx;
  line-height: 36rpx;
  text-align: center;
  font-size: 26rpx;
  color: #fff;
  background: rgba(17, 24, 39, 0.65);
  border-radius: 50%;
}
.composer-input {
  width: 100%;
  min-height: 64rpx;
  font-size: 26rpx;
  line-height: 1.6;
  color: #111827;
}
.composer-actions {
  display: flex;
  justify-content: flex-end;
  gap: 14rpx;
  margin-top: 14rpx;
}
.composer-btn {
  font-size: 24rpx;
  font-weight: 600;
  border-radius: 12rpx;
  padding: 14rpx 32rpx;
  background: #f3f4f6;
  color: #374151;
}
.composer-btn.disabled {
  opacity: 0.5;
}
.composer-stop {
  background: #fee2e2;
  color: #b91c1c;
}
.composer-send {
  background: #6366f1;
  color: #fff;
}
</style>

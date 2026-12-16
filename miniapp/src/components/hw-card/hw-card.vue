<template>
  <view class="hw-card" :class="[`hw-card-${item.status}`, { 'hw-card-highlight': highlight }]">
    <view class="card-title">{{ item.title }}</view>

    <view v-if="item.images && item.images.length" class="card-images">
      <image
        v-for="(img, index) in item.images"
        :key="index"
        class="card-img"
        :src="img"
        mode="aspectFill"
        @tap="onPreview(index)"
      />
    </view>

    <view class="card-meta">
      <text class="tag" :style="tagStyle(STATUS_COLORS[item.status])">{{ STATUS_LABELS[item.status] }}</text>
      <!-- 被家长打回重做：显示打回标记，提示需重做后再交给家长核对 -->
      <text v-if="item.redoCount" class="tag tag-redo">打回 {{ item.redoCount }} 次</text>
      <text v-if="item.completionType" class="tag" :style="tagStyle(COMPLETION_COLORS[item.completionType])">
        {{ COMPLETION_LABELS[item.completionType] }}
      </text>
      <!-- 跨天标识：作业归属多天时显示日期列表（周末作业周五布置、周六日继续做的场景） -->
      <text v-if="crossDayLabel" class="tag tag-cross">{{ crossDayLabel }}</text>
      <text v-if="item.feedbackAt" class="tag tag-feedback" @tap="$emit('edit', item)">AI 评语</text>
      <text v-if="item.estimatedMinutes" class="meta-text">预计 {{ humanizeMinutes(item.estimatedMinutes) }}</text>
      <!-- 已完成显示总用时；打回待重做时显示打回前累计用时 -->
      <text v-if="item.actualMinutes" class="meta-text">实际 {{ humanizeMinutes(item.actualMinutes) }}</text>
      <text v-else-if="item.redoMinutes" class="meta-text">累计 {{ humanizeMinutes(item.redoMinutes) }}</text>
      <text v-if="restLabel" class="meta-text meta-rest">休息 {{ restLabel }}</text>
      <text v-if="item.note" class="meta-text meta-note">{{ item.note }}</text>
    </view>

    <view class="card-actions">
      <view
        v-if="item.status === 'todo'"
        class="act-btn"
        :class="{ disabled: startDisabled }"
        @tap="onOperate('start')"
      >开始</view>
      <view v-if="item.status === 'doing'" class="act-btn" @tap="onOperate('pause')">暂停</view>
      <view v-if="item.status === 'paused'" class="act-btn act-primary" @tap="onOperate('resume')">继续</view>
      <view
        v-if="item.status !== 'done'"
        class="act-btn"
        :class="item.status === 'paused' ? '' : 'act-primary'"
        @tap="onOperate('done')"
      >完成</view>
      <view v-if="item.status === 'done'" class="act-btn" @tap="onOperate('undo')">撤销</view>
      <view class="act-btn" @tap="$emit('edit', item)">详情</view>
      <view class="act-btn act-danger" @tap="$emit('delete', item)">删除</view>
    </view>
  </view>
</template>

<script setup>
import { computed, ref, watch, onUnmounted } from 'vue'
import { humanizeMinutes } from '../../utils/date'
import {
  COMPLETION_LABELS,
  COMPLETION_COLORS,
  STATUS_LABELS,
  STATUS_COLORS,
  homeworkDates,
} from '../../utils/format'

const props = defineProps({
  item: { type: Object, required: true },
  /** 当前全孩子范围唯一进行中的作业 id；进行中的作业会锁住其他作业的「开始」按钮 */
  doingId: { type: String, default: '' },
  highlight: { type: Boolean, default: false },
})

const emit = defineEmits(['operate', 'edit', 'delete'])

const startDisabled = computed(() => !!props.doingId && props.doingId !== props.item.id)

const crossDayLabel = computed(() => {
  const dates = homeworkDates(props.item)
  if (dates.length <= 1) return ''
  return dates.map((d) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`).join('·')
})

/** 卡片上的累计休息时长：休息中实时走秒（含本次休息），其余显示已累计值 */
const now = ref(Date.now())
let timer = null
watch(
  () => props.item.pausedAt,
  (pausedAt) => {
    if (timer) {
      clearInterval(timer)
      timer = null
    }
    if (pausedAt !== undefined && pausedAt !== null) {
      timer = setInterval(() => {
        now.value = Date.now()
      }, 1000)
    }
  },
  { immediate: true },
)
onUnmounted(() => {
  if (timer) clearInterval(timer)
})

const restLabel = computed(() => {
  const seconds =
    (props.item.pausedSeconds ?? 0) +
    (props.item.pausedAt !== undefined && props.item.pausedAt !== null
      ? Math.max(0, Math.floor((now.value - props.item.pausedAt) / 1000))
      : 0)
  if (seconds <= 0) return ''
  return seconds < 60 ? `${seconds} 秒` : humanizeMinutes(Math.round(seconds / 60))
})

function tagStyle(colors) {
  if (!colors) return {}
  return { background: colors.bg, color: colors.text }
}

function onOperate(type) {
  if (type === 'start' && startDisabled.value) {
    uni.showToast({ title: '请先处理正在进行中的作业', icon: 'none' })
    return
  }
  emit('operate', { type, item: props.item })
}

function onPreview(index) {
  const urls = props.item.images ?? []
  uni.previewImage({ urls, current: index, fail: () => {} })
}
</script>

<style scoped>
.hw-card {
  background: #fff;
  border-radius: 20rpx;
  padding: 24rpx;
  margin-bottom: 20rpx;
  box-shadow: 0 2rpx 12rpx rgba(31, 41, 55, 0.06);
  border-left: 8rpx solid transparent;
}
.hw-card-doing {
  border-left-color: #3b82f6;
}
.hw-card-paused {
  border-left-color: #f59e0b;
}
.hw-card-done {
  border-left-color: #10b981;
  opacity: 0.86;
}
.hw-card-highlight {
  outline: 4rpx solid #6366f1;
  animation: card-pulse 1.2s ease-in-out 2;
}
@keyframes card-pulse {
  0%,
  100% {
    box-shadow: 0 2rpx 12rpx rgba(31, 41, 55, 0.06);
  }
  50% {
    box-shadow: 0 0 0 10rpx rgba(99, 102, 241, 0.18);
  }
}
.card-title {
  font-size: 30rpx;
  font-weight: 600;
  color: #111827;
  line-height: 1.4;
}
.card-images {
  display: flex;
  flex-wrap: wrap;
  gap: 12rpx;
  margin-top: 16rpx;
}
.card-img {
  width: 128rpx;
  height: 128rpx;
  border-radius: 16rpx;
  background: #f3f4f6;
}
.card-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12rpx;
  margin-top: 16rpx;
}
.tag {
  font-size: 20rpx;
  line-height: 1;
  padding: 8rpx 14rpx;
  border-radius: 8rpx;
  background: #f3f4f6;
  color: #6b7280;
}
.tag-redo {
  background: #ffedd5;
  color: #c2410c;
}
.tag-cross {
  background: #f3e8ff;
  color: #7e22ce;
}
.tag-feedback {
  background: #ffedd5;
  color: #ea580c;
}
.meta-text {
  font-size: 22rpx;
  color: #6b7280;
}
.meta-rest {
  color: #d97706;
}
.meta-note {
  color: #9ca3af;
  word-break: break-all;
}
.card-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 14rpx;
  margin-top: 20rpx;
  padding-top: 18rpx;
  border-top: 1rpx solid #f3f4f6;
}
.act-btn {
  font-size: 24rpx;
  line-height: 1;
  padding: 12rpx 24rpx;
  border-radius: 10rpx;
  background: #f3f4f6;
  color: #374151;
}
.act-btn:active {
  opacity: 0.75;
}
.act-primary {
  background: #6366f1;
  color: #fff;
}
.act-danger {
  color: #ef4444;
}
.act-btn.disabled {
  opacity: 0.45;
}
</style>

<template>
  <view class="cal">
    <!-- 收起态摘要条：只显示当前日期，点它上拉弹窗选日期 -->
    <!-- <view class="cal-summary" @tap="openSheet">
      <text class="cal-summary-date">{{ summaryLabel }}</text>
      <view class="cal-summary-right">
        <text v-if="selectedStat" class="cal-summary-stat">{{ selectedStat.done }}/{{ selectedStat.total }}</text>
        <text class="cal-summary-arrow">▾</text>
      </view>
    </view> -->
    <!-- 上拉弹窗：底部滑出的完整月历选择器 -->
    <view v-if="sheetOpen" class="cal-mask" @tap="closeSheet">
      <view class="cal-sheet" @tap.stop>
        <view class="cal-sheet-bar">
          <text class="cal-sheet-title">选择日期</text>
          <view class="cal-sheet-close" @tap="closeSheet">✕</view>
        </view>
        <view class="cal-head">
          <view class="cal-nav" @tap="changeMonth(-1)">‹</view>
          <text class="cal-title">{{ viewYear }} 年 {{ viewMonth }} 月</text>
          <view class="cal-nav" @tap="changeMonth(1)">›</view>
        </view>
        <view class="cal-week">
          <text v-for="label in WEEK_LABELS" :key="label" class="cal-week-item">{{ label }}</text>
        </view>
        <view class="cal-grid">
          <view v-for="(cell, index) in cells" :key="index" class="cal-cell">
            <view
              v-if="cell.day"
              class="cal-day"
              :class="cellClasses(cell)"
              @tap="select(cell.key)"
            >{{ cell.day }}</view>
          </view>
        </view>
        <view class="cal-legend">
          <text class="legend-item"><text class="dot dot-today" />今天</text>
          <text class="legend-item"><text class="dot dot-done" />全部完成</text>
          <text class="legend-item"><text class="dot dot-pending" />有未完成</text>
        </view>
      </view>
    </view>
  </view>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { fromDateKey, todayKey } from '../../utils/date'

const props = defineProps({
  /** 当前选中的日期 YYYY-MM-DD */
  modelValue: { type: String, required: true },
  /** 日期 → { total, done }，用于圈注（数据源 /api/homework/dates） */
  counts: { type: Object, default: () => ({}) },
})

const emit = defineEmits(['update:modelValue', 'select'])

const WEEK_LABELS = ['日', '一', '二', '三', '四', '五', '六']

/** 月历收起为摘要条，点摘要条弹出底部日期选择弹窗 */
const sheetOpen = ref(false)
function openSheet() {
  sheetOpen.value = true
}
function closeSheet() {
  sheetOpen.value = false
}
/** 选中日期当天的完成统计，收起态直接展示（无作业时不显示） */
// 摘要条暂时隐藏，逻辑保留备用
// const selectedStat = computed(() => props.counts[props.modelValue])
/** 摘要条文案：如「12月16日 周三」，跨年时带上年份 */
// const summaryLabel = computed(() => {
//   const date = fromDateKey(props.modelValue)
//   const yearPrefix = date.getFullYear() !== new Date().getFullYear() ? `${date.getFullYear()}年` : ''
//   return `${yearPrefix}${date.getMonth() + 1}月${date.getDate()}日 周${WEEK_LABELS[date.getDay()]}`
// })

/** 视图年月默认跟随选中日期 */
const init = fromDateKey(props.modelValue)
const viewYear = ref(init.getFullYear())
const viewMonth = ref(init.getMonth() + 1)

watch(
  () => props.modelValue,
  (key) => {
    const date = fromDateKey(key)
    viewYear.value = date.getFullYear()
    viewMonth.value = date.getMonth() + 1
  },
)

function changeMonth(delta) {
  let month = viewMonth.value + delta
  let year = viewYear.value
  if (month < 1) {
    month = 12
    year -= 1
  } else if (month > 12) {
    month = 1
    year += 1
  }
  viewYear.value = year
  viewMonth.value = month
}

const cells = computed(() => {
  const firstDay = new Date(viewYear.value, viewMonth.value - 1, 1).getDay()
  const daysInMonth = new Date(viewYear.value, viewMonth.value, 0).getDate()
  const list = []
  for (let i = 0; i < firstDay; i += 1) list.push({ day: 0 })
  for (let day = 1; day <= daysInMonth; day += 1) {
    const key = `${viewYear.value}-${String(viewMonth.value).padStart(2, '0')}-${String(day).padStart(2, '0')}`
    list.push({ day, key, stat: props.counts[key] })
  }
  return list
})

/** 圈注规则：选中填充 > 今天蓝圈 > 全部完成绿圈 > 有未完成红圈 */
function cellClasses(cell) {
  const today = todayKey()
  return {
    'cal-selected': cell.key === props.modelValue,
    'cal-today': cell.key === today,
    'cal-done': cell.key !== today && cell.stat && cell.stat.done >= cell.stat.total,
    'cal-pending': cell.key !== today && cell.stat && cell.stat.done < cell.stat.total,
  }
}

function select(key) {
  emit('update:modelValue', key)
  emit('select', key)
  // 选完日期自动关闭弹窗
  closeSheet()
}

/** 供父组件（如看板顶部日期条）直接打开选择弹窗 */
defineExpose({ openSheet })
</script>

<style scoped>
/* 摘要条隐藏期间，根节点不占位（平时只承载弹窗，弹窗本身 fixed 定位）
.cal {
  margin-top: 16rpx;
  background: #f9fafb;
  border-radius: 16rpx;
  padding: 16rpx;
}
*/
/* 摘要条暂时隐藏，样式保留备用
.cal-summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6rpx 8rpx;
}
.cal-summary-date {
  font-size: 28rpx;
  font-weight: 600;
  color: #111827;
}
.cal-summary-right {
  display: flex;
  align-items: center;
  gap: 12rpx;
}
.cal-summary-stat {
  font-size: 22rpx;
  color: #6b7280;
}
.cal-summary-arrow {
  font-size: 22rpx;
  color: #9ca3af;
}
*/
/* 上拉弹窗：全屏遮罩 + 底部滑入面板 */
.cal-mask {
  position: fixed;
  left: 0;
  top: 0;
  right: 0;
  bottom: 0;
  background: rgba(17, 24, 39, 0.5);
  z-index: 999;
  display: flex;
  align-items: flex-end;
  animation: cal-fade 0.2s ease;
}
.cal-sheet {
  width: 100%;
  background: #fff;
  border-radius: 32rpx 32rpx 0 0;
  padding: 24rpx 32rpx calc(32rpx + env(safe-area-inset-bottom));
  animation: cal-slide-up 0.24s ease;
}
.cal-sheet-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8rpx;
}
.cal-sheet-title {
  font-size: 30rpx;
  font-weight: 700;
  color: #111827;
}
.cal-sheet-close {
  width: 56rpx;
  height: 56rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 28rpx;
  color: #9ca3af;
  background: #f3f4f6;
  border-radius: 50%;
}
@keyframes cal-fade {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}
@keyframes cal-slide-up {
  from {
    transform: translateY(30%);
  }
  to {
    transform: translateY(0);
  }
}
.cal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.cal-title {
  font-size: 26rpx;
  font-weight: 600;
  color: #374151;
}
.cal-nav {
  width: 56rpx;
  height: 56rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 32rpx;
  color: #6b7280;
  background: #fff;
  border-radius: 12rpx;
}
.cal-week {
  display: flex;
  margin-top: 12rpx;
}
.cal-week-item {
  flex: 1;
  text-align: center;
  font-size: 22rpx;
  color: #9ca3af;
}
.cal-grid {
  display: flex;
  flex-wrap: wrap;
}
.cal-cell {
  width: 14.28%;
  display: flex;
  justify-content: center;
  padding: 6rpx 0;
}
.cal-day {
  width: 60rpx;
  height: 60rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 24rpx;
  color: #374151;
  border-radius: 50%;
  border: 3rpx solid transparent;
}
.cal-selected {
  background: #6366f1;
  color: #fff;
}
.cal-today {
  border-color: #6366f1;
}
.cal-done {
  border-color: #10b981;
}
.cal-pending {
  border-color: #ef4444;
}
.cal-legend {
  display: flex;
  gap: 24rpx;
  margin-top: 8rpx;
}
.legend-item {
  font-size: 20rpx;
  color: #9ca3af;
  display: flex;
  align-items: center;
  gap: 8rpx;
}
.dot {
  width: 16rpx;
  height: 16rpx;
  border-radius: 50%;
  display: inline-block;
}
.dot-today {
  border: 3rpx solid #6366f1;
}
.dot-done {
  border: 3rpx solid #10b981;
}
.dot-pending {
  border: 3rpx solid #ef4444;
}
</style>

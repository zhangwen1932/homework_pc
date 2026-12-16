<template>
  <view class="page">
    <!-- 顶部：孩子 / 作业本 两级切换 + 日期快捷切换 -->
    <view class="head">
      <view class="head-pickers">
        <picker mode="selector" :range="studentNames" :value="studentIndex" @change="onStudentChange">
          <view class="picker-box">
            <text class="picker-main">{{ currentStudentName || '选择孩子' }}</text>
            <text class="picker-arrow">▾</text>
          </view>
        </picker>
        <picker mode="selector" :range="bookNames" :value="bookIndex" @change="onBookChange">
          <view class="picker-box">
            <text class="picker-main">{{ currentBookName || '选择作业本' }}</text>
            <text class="picker-arrow">▾</text>
          </view>
        </picker>
      </view>
      <view class="date-switch">
        <view class="date-nav" @tap="shiftDate(-1)">‹</view>
        <text class="date-label" @tap="openCalendar">{{ dateLabel }}</text>
        <view class="date-nav" @tap="shiftDate(1)">›</view>
        <view v-if="dateKey !== today" class="date-today" @tap="backToday">回到今天</view>
      </view>
    </view>

    <!-- 月历：圈注哪些天有作业 / 全部完成 / 有未完成 -->
    <month-calendar ref="calendarRef" v-model="dateKey" :counts="dateCounts" />

    <!-- 统计区 -->
    <view class="stats">
      <view class="stat">
        <text class="stat-label">已完成</text>
        <text class="stat-value">{{ done }}<text class="stat-sub">/{{ items.length }}</text></text>
      </view>
      <view class="stat">
        <text class="stat-label">完成率</text>
        <text class="stat-value">{{ rate }}<text class="stat-sub">%</text></text>
      </view>
      <view class="stat">
        <text class="stat-label">累计用时</text>
        <text class="stat-value stat-small">{{ minutes ? humanizeMinutes(minutes) : '—' }}</text>
      </view>
      <view class="stat">
        <text class="stat-label">休息时长</text>
        <text class="stat-value stat-small">{{ totalRestLabel }}</text>
      </view>
    </view>
    <view class="progress-row">
      <progress :percent="rate" stroke-width="6" activeColor="#6366f1" backgroundColor="#e5e7eb" />
    </view>

    <!-- 全孩子范围唯一进行中 / 休息中的作业横幅，点击定位 -->
    <view
      v-if="doingItem"
      class="doing-banner"
      :class="{ 'is-paused': doingItem.status === 'paused' }"
      @tap="focusDoing"
    >
      <text class="doing-label">{{ doingItem.status === 'paused' ? '休息中' : '正在进行' }}</text>
      <view class="doing-info">
        <text class="doing-subject" :style="{ color: subjectTextColor(doingItem.subject) }">{{ doingItem.subject }}</text>
        <text class="doing-title">{{ doingItem.title }}</text>
        <text v-if="doingItem.bookId !== state.currentBookId" class="doing-extra">{{ bookNameOf(doingItem.bookId) }}</text>
        <text v-if="doingItem.date !== dateKey" class="doing-extra">{{ doingItem.date }} 开始</text>
      </view>
      <text class="doing-timer">{{ doingItem.status === 'paused' ? '本次休息' : '已用时' }} {{ elapsedLabel }}</text>
    </view>

    <!-- 学科分组 Tab，未完成数用角标挂在学科名右上角 -->
    <scroll-view v-if="items.length" class="tabs" scroll-x :show-scrollbar="false">
      <view class="tabs-inner">
        <view
          v-for="group in groups"
          :key="group.subject"
          class="tab"
          :class="{ 'tab-active': activeTab === group.subject }"
          @tap="activeTab = group.subject"
        >
          <text
            class="tab-label"
            :style="{ color: activeTab === group.subject ? '#6366f1' : subjectTextColor(group.subject) }"
          >{{ group.subject }}</text>
          <view v-if="group.pending" class="tab-badge">{{ group.pending }}</view>
        </view>
      </view>
    </scroll-view>

    <!-- 卡片列表 -->
    <view v-if="items.length === 0" class="empty">
      <text class="empty-title">这一天还没有作业记录。</text>
      <text class="empty-sub">可以去「AI 小管家」页说一句「明天有英语单词听写」试试。</text>
    </view>
    <view v-else class="cards">
      <view v-for="item in activeGroupItems" :key="item.id" :id="`card-${item.id}`">
        <hw-card
          :item="item"
          :doing-id="doingItem ? doingItem.id : ''"
          :highlight="highlightId === item.id"
          @operate="onOperate"
          @edit="goDetail"
          @delete="onDelete"
        />
      </view>
    </view>

    <!-- 底部：待完成数 + 一键顺延 + 回到今天 + 清空本子 -->
    <view class="foot">
      <text class="foot-pending">今日待完成 <text class="strong">{{ items.length - done }}</text> 项</text>
      <view class="foot-btns">
        <view v-if="pendingItems.length" class="foot-btn foot-postpone" @tap="openPostpone">一键顺延未完成</view>
        <view v-if="dateKey !== today" class="foot-btn" @tap="backToday">回到今天</view>
        <view class="foot-btn foot-clear" @tap="onClear">清空本子</view>
      </view>
    </view>

    <!-- 完成方式弹窗：没点过「开始」直接完成时选择 -->
    <view v-if="completionTarget" class="mask" @tap="completionTarget = null">
      <view class="modal" @tap.stop>
        <view class="modal-title">《{{ completionTarget.title }}》是在哪里完成的？</view>
        <view class="modal-desc">这份作业没有点过「开始」计时，请选择它的完成方式：</view>
        <view class="modal-btns">
          <view class="modal-btn" @tap="completeWith('school')">学校直接完成了</view>
          <view class="modal-btn" @tap="completeWith('untimed_home')">在家里做完，但没计时</view>
        </view>
      </view>
    </view>

    <!-- 一键顺延弹窗：把未完成作业加到目标日期（跨天场景） -->
    <view v-if="postponeOpen" class="mask" @tap="postponeOpen = false">
      <view class="modal" @tap.stop>
        <view class="modal-title">顺延未完成作业</view>
        <view class="modal-desc">
          把当天 <text class="strong">{{ pendingItems.length }}</text> 项未完成的作业加到目标日期，这些作业会同时出现在两天里，哪天做完都算完成。
        </view>
        <picker mode="date" :value="postponeTarget" @change="onPostponeDate">
          <view class="date-picker">{{ postponeTarget }}</view>
        </picker>
        <view class="modal-btns">
          <view class="modal-btn modal-cancel" @tap="postponeOpen = false">取消</view>
          <view class="modal-btn modal-ok" @tap="submitPostpone">顺延</view>
        </view>
      </view>
    </view>

    <!-- 自定义底部导航 -->
    <tab-bar current="index" />
  </view>
</template>

<script setup>
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { bookStore, homeworkStore, state } from '../../store'
import { pushActionResult } from '../../store/chat'
import { uiState } from '../../store/ui'
import { executeTool } from '../../agent/tools'
import { request } from '../../api/request'
import { formatDateLabel, fromDateKey, humanizeMinutes, shiftDateKey, todayKey } from '../../utils/date'
import { subjectTextColor } from '../../utils/format'
import HwCard from '../../components/hw-card/hw-card.vue'
import MonthCalendar from '../../components/month-calendar/month-calendar.vue'
import TabBar from '../../components/tab-bar/tab-bar.vue'

const today = computed(() => todayKey())
/** 看板选中日期，存到共享 UI 状态：AI 页的「当前日期」跟这里保持一致 */
const dateKey = computed({
  get: () => uiState.dateKey,
  set: (value) => {
    uiState.dateKey = value
  },
})
/** 当前激活的学科 tab */
const activeTab = ref('')
/** 点横幅定位后要高亮的卡片 */
const highlightId = ref('')
/** 全孩子范围内唯一进行中/休息中的作业（可能在别的本子、别的日期） */
const doingItem = ref(null)
const postponeOpen = ref(false)
const postponeTarget = ref('')
/** 没点过开始的「完成」目标，弹窗选择完成方式 */
const completionTarget = ref(null)
/** 实时走秒用的当前时间戳（休息时长 / 横幅计时共用） */
const now = ref(Date.now())

/* ---------------- 孩子与本子 ---------------- */

const studentNames = computed(() => state.students.map((student) => student.name))
const studentIndex = computed(() => state.students.findIndex((s) => s.id === state.currentStudentId))
const currentStudentName = computed(
  () => state.students.find((s) => s.id === state.currentStudentId)?.name ?? '',
)
const studentBooks = computed(() => state.books.filter((b) => b.studentId === state.currentStudentId))
const bookNames = computed(() => studentBooks.value.map((book) => book.name))
const bookIndex = computed(() => studentBooks.value.findIndex((b) => b.id === state.currentBookId))
const currentBookName = computed(
  () => state.books.find((b) => b.id === state.currentBookId)?.name ?? '',
)

function onStudentChange(event) {
  const id = state.students[Number(event.detail.value)]?.id
  if (id) bookStore.selectStudent(id)
}
function onBookChange(event) {
  const id = studentBooks.value[Number(event.detail.value)]?.id
  if (id) bookStore.select(id)
}

/* ---------------- 当日数据与统计 ---------------- */

const items = computed(() => homeworkStore.getByDate(state.currentBookId, dateKey.value))
const done = computed(() => items.value.filter((item) => item.status === 'done').length)
const rate = computed(() => (items.value.length ? Math.round((done.value / items.value.length) * 100) : 0))
/** 累计用时：已完成看实际用时，打回待重做看打回前累计 */
const minutes = computed(() =>
  items.value.reduce((sum, item) => sum + (item.actualMinutes ?? item.redoMinutes ?? 0), 0),
)
const pendingItems = computed(() => items.value.filter((item) => item.status !== 'done'))
const dateCounts = computed(() => state.dateCounts)
const dateLabel = computed(() => formatDateLabel(dateKey.value))

const resting = computed(() => items.value.some((item) => item.pausedAt !== undefined && item.pausedAt !== null))
const needsTick = computed(() => resting.value || !!doingItem.value)
let timer = null
watch(
  needsTick,
  (on) => {
    if (on && !timer) {
      timer = setInterval(() => {
        now.value = Date.now()
      }, 1000)
    }
    if (!on && timer) {
      clearInterval(timer)
      timer = null
    }
  },
  { immediate: true },
)
onUnmounted(() => {
  if (timer) clearInterval(timer)
})

/** 当天全部作业的累计休息总时长（休息中的实时走秒） */
const totalRestLabel = computed(() => {
  const seconds = items.value.reduce(
    (sum, item) =>
      sum +
      (item.pausedSeconds ?? 0) +
      (item.pausedAt !== undefined && item.pausedAt !== null
        ? Math.max(0, Math.floor((now.value - item.pausedAt) / 1000))
        : 0),
    0,
  )
  return seconds > 0 ? humanizeMinutes(Math.round(seconds / 60)) : '—'
})

/* ---------------- 学科分组 ---------------- */

const groups = computed(() => {
  const map = new Map()
  for (const item of items.value) {
    const list = map.get(item.subject)
    if (list) list.push(item)
    else map.set(item.subject, [item])
  }
  return Array.from(map, ([subject, list]) => ({
    subject,
    list,
    pending: list.filter((item) => item.status !== 'done').length,
  }))
})
/** 切本子/日期后原学科可能不存在：回落到第一个学科，避免面板空白 */
watch(groups, (list) => {
  if (activeTab.value && !list.some((group) => group.subject === activeTab.value)) {
    activeTab.value = list[0]?.subject ?? ''
  }
})
const activeGroupItems = computed(
  () => groups.value.find((group) => group.subject === activeTab.value)?.list ?? groups.value[0]?.list ?? [],
)

/* ---------------- 数据加载 ---------------- */

/** 全孩子范围查询唯一进行中/休息中的作业（可能是别的本子、别的日期开始的） */
async function refreshDoing() {
  const sid = state.currentStudentId
  if (!sid) {
    doingItem.value = null
    return
  }
  try {
    const payload = await request(`/api/homework?studentId=${encodeURIComponent(sid)}`)
    const found = Object.values(payload.data ?? {})
      .flat()
      .find((item) => item.status === 'doing' || item.status === 'paused')
    doingItem.value = found ?? null
  } catch {
    doingItem.value = null
  }
}

function bookNameOf(bookId) {
  return state.books.find((book) => book.id === bookId)?.name ?? ''
}

/** 切本子或日期后重新拉当天作业 */
watch(
  () => [state.currentBookId, dateKey.value],
  ([bookId]) => {
    if (!bookId) return
    homeworkStore.refreshDate(bookId, dateKey.value).catch(() => {})
  },
  { immediate: true },
)
/** 切本子后重新拉日历圈注数据 */
watch(
  () => state.currentBookId,
  (bookId) => {
    if (bookId) homeworkStore.refreshDateCounts(bookId).catch(() => {})
  },
)
/** 切孩子后刷新进行中横幅 */
watch(
  () => state.currentStudentId,
  () => refreshDoing(),
)

onShow(() => {
  bookStore
    .refresh()
    .then(() => {
      refreshDoing()
    })
    .catch(() => {})
})

/* ---------------- 日期切换 ---------------- */

function shiftDate(delta) {
  dateKey.value = shiftDateKey(dateKey.value, delta)
}
/** 点顶部日期文字：打开日历选择弹窗（组件内部实现，通过 ref 调用） */
const calendarRef = ref(null)
function openCalendar() {
  calendarRef.value?.openSheet()
}
function backToday() {
  dateKey.value = todayKey()
}

/* ---------------- 进行中横幅 ---------------- */

function formatElapsed(totalSeconds) {
  const h = Math.floor(totalSeconds / 3600)
  const m = Math.floor((totalSeconds % 3600) / 60)
  const s = totalSeconds % 60
  const pad = (n) => String(n).padStart(2, '0')
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`
}

/** 工作中显示已作业时长（扣除历史暂停），休息中实时统计本次休息时长 */
const elapsedLabel = computed(() => {
  const item = doingItem.value
  if (!item) return ''
  if (item.pausedAt !== undefined && item.pausedAt !== null) {
    return formatElapsed(Math.max(0, Math.floor((now.value - item.pausedAt) / 1000)))
  }
  const seconds = Math.max(
    0,
    (item.actualMinutes ?? 0) * 60 +
      Math.floor((now.value - (item.startedAt ?? item.updatedAt)) / 1000) -
      (item.pausedSeconds ?? 0),
  )
  return formatElapsed(seconds)
})

/** 点横幅：切到该作业所在的本子、日期和学科 tab，并高亮对应卡片 */
async function focusDoing() {
  const item = doingItem.value
  if (!item) return
  if (item.bookId && item.bookId !== state.currentBookId) bookStore.select(item.bookId)
  const diff = Math.round((fromDateKey(item.date).getTime() - fromDateKey(dateKey.value).getTime()) / 86400000)
  if (diff !== 0) dateKey.value = shiftDateKey(dateKey.value, diff)
  activeTab.value = item.subject
  highlightId.value = item.id
  await nextTick()
  setTimeout(() => {
    uni.pageScrollTo({ selector: `#card-${item.id}`, duration: 300, fail: () => {} })
  }, 120)
  setTimeout(() => {
    if (highlightId.value === item.id) highlightId.value = ''
  }, 2400)
}

/* ---------------- 手动操作（与 AI 共用同一套工具） ---------------- */

async function handleAction(name, args) {
  const trace = await executeTool(name, args, {
    date: dateKey.value,
    bookId: state.currentBookId,
    bookName: currentBookName.value,
  })
  pushActionResult(trace)
  refreshDoing()
}

/** 卡片按钮事件分发：状态流转（完成按钮的特殊分支在页面处理） */
function onOperate({ type, item }) {
  if (type === 'start' || type === 'resume') {
    handleAction('update_homework', { id: item.id, status: 'doing' })
    return
  }
  if (type === 'pause') {
    handleAction('update_homework', { id: item.id, status: 'paused' })
    return
  }
  if (type === 'done') {
    // 点过开始（含休息中）→ 家里计时完成直接标记；没点开始 → 弹窗选完成方式
    if (item.startedAt) handleAction('update_homework', { id: item.id, status: 'done' })
    else completionTarget.value = item
    return
  }
  if (type === 'undo') handleAction('update_homework', { id: item.id, status: 'todo' })
}

function completeWith(completionType) {
  const target = completionTarget.value
  completionTarget.value = null
  if (target) handleAction('update_homework', { id: target.id, status: 'done', completion_type: completionType })
}

function goDetail(item) {
  uni.navigateTo({ url: `/pages/detail/detail?id=${item.id}` })
}

function onDelete(item) {
  uni.showModal({
    title: '删除作业',
    content: `确定删除「${item.subject} · ${item.title}」这条作业记录吗？`,
    confirmText: '删除',
    confirmColor: '#ef4444',
    success: (res) => {
      if (res.confirm) handleAction('delete_homework', { id: item.id })
    },
  })
}

function onClear() {
  if (!state.currentBookId) return
  uni.showModal({
    title: '清空当天作业',
    content: `确定清空「${currentBookName.value || '当前作业本'}」在 ${dateKey.value} 这天的作业记录吗？（其他日期不受影响）`,
    confirmText: '清空',
    confirmColor: '#ef4444',
    success: (res) => {
      if (res.confirm) {
        homeworkStore.clearBook(state.currentBookId, dateKey.value).catch((error) => {
          uni.showToast({ title: error.message || '清空失败', icon: 'none' })
        })
      }
    },
  })
}

/* ---------------- 一键顺延 ---------------- */

function openPostpone() {
  postponeTarget.value = shiftDateKey(dateKey.value, 1)
  postponeOpen.value = true
}

function onPostponeDate(event) {
  postponeTarget.value = event.detail.value
}

async function submitPostpone() {
  const targetDate = postponeTarget.value
  const bookId = state.currentBookId
  if (!targetDate || !bookId) return
  if (targetDate === dateKey.value) {
    uni.showToast({ title: '目标日期不能是当天', icon: 'none' })
    return
  }
  try {
    // 把目标日期并进每条未完成作业的跨天日期，作业会同时出现在这些天里
    for (const item of pendingItems.value) {
      const dates = [...new Set([...(item.dates ?? []), targetDate])].filter((d) => d !== item.date).sort()
      await homeworkStore.patch(item.id, { dates })
    }
    uni.showToast({ title: `已把 ${pendingItems.value.length} 项作业顺延到 ${targetDate}`, icon: 'none' })
    postponeOpen.value = false
  } catch (error) {
    uni.showToast({ title: `顺延失败：${error.message || error}`, icon: 'none' })
  }
}
</script>

<style scoped>
.page {
  /* 底部留出自定义 tabBar 的高度 + 安全区 */
  padding: 20rpx 24rpx calc(160rpx + env(safe-area-inset-bottom));
}
.head {
  background: #fff;
  border-radius: 20rpx;
  padding: 20rpx;
  box-shadow: 0 2rpx 12rpx rgba(31, 41, 55, 0.06);
}
.head-pickers {
  display: flex;
  gap: 16rpx;
}
.picker-box {
  display: flex;
  align-items: center;
  gap: 8rpx;
  background: #f3f4f6;
  border-radius: 12rpx;
  padding: 12rpx 20rpx;
}
.picker-main {
  font-size: 26rpx;
  font-weight: 600;
  color: #111827;
  max-width: 240rpx;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.picker-arrow {
  font-size: 20rpx;
  color: #9ca3af;
}
.date-switch {
  display: flex;
  align-items: center;
  gap: 16rpx;
  margin-top: 20rpx;
}
.date-nav {
  width: 56rpx;
  height: 56rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 32rpx;
  color: #6b7280;
  background: #f3f4f6;
  border-radius: 12rpx;
}
.date-label {
  flex: 1;
  text-align: center;
  font-size: 26rpx;
  font-weight: 600;
  color: #374151;
}
.date-today {
  font-size: 22rpx;
  color: #6366f1;
  background: #eef2ff;
  border-radius: 10rpx;
  padding: 10rpx 16rpx;
}

.stats {
  display: flex;
  margin-top: 20rpx;
  background: #fff;
  border-radius: 20rpx;
  padding: 24rpx 0;
  box-shadow: 0 2rpx 12rpx rgba(31, 41, 55, 0.06);
}
.stat {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8rpx;
}
.stat-label {
  font-size: 22rpx;
  color: #9ca3af;
}
.stat-value {
  font-size: 34rpx;
  font-weight: 700;
  color: #111827;
}
.stat-small {
  font-size: 26rpx;
}
.stat-sub {
  font-size: 22rpx;
  color: #9ca3af;
  font-weight: 600;
}
.progress-row {
  margin-top: 16rpx;
}

.doing-banner {
  display: flex;
  align-items: center;
  gap: 16rpx;
  margin-top: 20rpx;
  background: linear-gradient(90deg, #fff7ed, #fff1f2);
  border: 1rpx solid #fdba74;
  border-radius: 16rpx;
  padding: 20rpx;
}
.doing-banner.is-paused {
  background: linear-gradient(90deg, #fff7ed, #ffedd5);
  border-color: #fdba74;
}
.doing-label {
  font-size: 22rpx;
  font-weight: 700;
  color: #fff;
  background: #f97316;
  border-radius: 999rpx;
  padding: 8rpx 20rpx;
  flex-shrink: 0;
}
.doing-info {
  flex: 1;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10rpx;
  overflow: hidden;
}
.doing-subject {
  font-size: 24rpx;
  font-weight: 600;
}
.doing-title {
  font-size: 24rpx;
  color: #374151;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.doing-extra {
  font-size: 20rpx;
  color: #9ca3af;
}
.doing-timer {
  font-size: 24rpx;
  font-weight: 700;
  color: #6b7280;
  flex-shrink: 0;
  font-variant-numeric: tabular-nums;
}
.is-paused .doing-timer {
  color: #ea580c;
}

.tabs {
  margin-top: 20rpx;
  white-space: nowrap;
}
.tabs-inner {
  display: flex;
  flex-direction: row;
  gap: 12rpx;
  /* 上下留出角标溢出空间，避免被 scroll-view 裁剪 */
  padding: 12rpx 12rpx 0;
}
.tab {
  position: relative;
  display: inline-flex;
  align-items: center;
  background: #fff;
  border-radius: 12rpx;
  padding: 14rpx 28rpx;
  border: 2rpx solid #f3f4f6;
}
.tab-active {
  border-color: #6366f1;
  background: #eef2ff;
}
.tab-label {
  font-size: 26rpx;
  font-weight: 600;
}
.tab-badge {
  position: absolute;
  top: -10rpx;
  right: -10rpx;
  min-width: 32rpx;
  height: 32rpx;
  line-height: 32rpx;
  text-align: center;
  font-size: 20rpx;
  color: #fff;
  background: #ef4444;
  border-radius: 16rpx;
  padding: 0 6rpx;
}

.empty {
  background: #fff;
  border-radius: 20rpx;
  padding: 96rpx 32rpx;
  margin-top: 20rpx;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12rpx;
}
.empty-title {
  font-size: 26rpx;
  color: #6b7280;
}
.empty-sub {
  font-size: 22rpx;
  color: #9ca3af;
}

.cards {
  margin-top: 20rpx;
}

.foot {
  margin-top: 24rpx;
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 16rpx;
}
.foot-pending {
  font-size: 24rpx;
  color: #6b7280;
}
.strong {
  font-weight: 700;
  color: #111827;
}
.foot-btns {
  display: flex;
  flex-wrap: wrap;
  gap: 14rpx;
}
.foot-btn {
  font-size: 22rpx;
  background: #fff;
  color: #374151;
  border-radius: 10rpx;
  padding: 12rpx 20rpx;
  border: 1rpx solid #e5e7eb;
}
.foot-postpone {
  background: #6366f1;
  color: #fff;
  border-color: #6366f1;
}
.foot-clear {
  color: #ef4444;
  border-color: #fecaca;
}

.mask {
  position: fixed;
  left: 0;
  top: 0;
  right: 0;
  bottom: 0;
  background: rgba(17, 24, 39, 0.5);
  z-index: 999;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 48rpx;
}
.modal {
  width: 100%;
  background: #fff;
  border-radius: 24rpx;
  padding: 36rpx 32rpx;
}
.modal-title {
  font-size: 30rpx;
  font-weight: 700;
  color: #111827;
}
.modal-desc {
  font-size: 24rpx;
  color: #6b7280;
  margin-top: 16rpx;
  line-height: 1.6;
}
.date-picker {
  margin-top: 20rpx;
  background: #f9fafb;
  border: 1rpx solid #e5e7eb;
  border-radius: 12rpx;
  padding: 20rpx;
  font-size: 28rpx;
  color: #111827;
  text-align: center;
}
.modal-btns {
  display: flex;
  gap: 16rpx;
  margin-top: 32rpx;
}
.modal-btn {
  flex: 1;
  text-align: center;
  font-size: 26rpx;
  font-weight: 600;
  color: #374151;
  background: #f3f4f6;
  border-radius: 12rpx;
  padding: 20rpx 0;
}
.modal-btn:active {
  opacity: 0.75;
}
.modal-cancel {
  color: #6b7280;
}
.modal-ok {
  background: #6366f1;
  color: #fff;
}
</style>

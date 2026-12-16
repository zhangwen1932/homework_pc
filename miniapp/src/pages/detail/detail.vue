<template>
  <view class="page">
    <!-- 加载中 -->
    <view v-if="item === undefined" class="center">
      <text class="center-text">加载作业详情…</text>
    </view>

    <!-- 不存在 -->
    <view v-else-if="item === null" class="center">
      <text class="center-text">没有找到这条作业，可能已被删除</text>
      <view class="center-btn" @tap="goBack">返回</view>
    </view>

    <template v-else>
      <!-- 顶部：标题 + 状态 + 编辑入口 -->
      <view class="head">
        <view class="head-main">
          <view class="head-title-row">
            <text class="head-title">{{ item.title }}</text>
            <text class="tag">{{ item.subject }}</text>
            <text class="tag" :style="tagStyle(STATUS_COLORS[item.status])">{{ STATUS_LABELS[item.status] }}</text>
          </view>
          <text class="head-sub">
            {{ homeworkDates(item).join(' ~ ') }}{{ item.estimatedMinutes ? ` · 预计 ${humanizeMinutes(item.estimatedMinutes)}` : '' }}{{ item.actualMinutes ? ` · 实际 ${humanizeMinutes(item.actualMinutes)}` : '' }}
          </text>
        </view>
        <view class="head-edit" @tap="openEdit">{{ editing ? '取消编辑' : '编辑' }}</view>
      </view>

      <!-- 编辑表单 -->
      <view v-if="editing" class="card">
        <view class="card-title">编辑作业</view>
        <view class="form-item">
          <text class="form-label">科目</text>
          <input v-model="form.subject" class="form-input" placeholder="如：数学、语文" />
        </view>
        <view class="form-item">
          <text class="form-label">作业内容</text>
          <input v-model="form.title" class="form-input" placeholder="如：口算第 12 页" />
        </view>
        <view class="form-item">
          <text class="form-label">状态</text>
          <picker mode="selector" :range="statusLabels" :value="statusIndex" @change="onStatusChange">
            <view class="form-input form-picker">{{ form.statusLabel }}</view>
          </picker>
        </view>
        <view class="form-item">
          <text class="form-label">日期</text>
          <picker mode="date" :value="form.date" @change="(e) => (form.date = e.detail.value)">
            <view class="form-input form-picker">{{ form.date }}</view>
          </picker>
        </view>
        <view class="form-row">
          <view class="form-item is-half">
            <text class="form-label">预计用时（分钟）</text>
            <input v-model="form.estimated" class="form-input" type="number" placeholder="留空表示未设置" />
          </view>
          <view class="form-item is-half">
            <text class="form-label">实际用时（分钟）</text>
            <input v-model="form.actual" class="form-input" type="number" placeholder="留空表示未设置" />
          </view>
        </view>
        <view class="form-item">
          <text class="form-label">备注</text>
          <textarea v-model="form.note" class="form-input form-textarea" :maxlength="200" placeholder="可留空" />
        </view>
        <view class="form-item">
          <text class="form-label">作业图片（最多 {{ MAX_IMAGES }} 张）</text>
          <view class="thumb-list">
            <view v-for="(img, index) in editImages" :key="index" class="thumb">
              <image class="thumb-img" :src="img" mode="aspectFill" @tap="previewList(editImages, index)" />
              <view class="thumb-remove" @tap="removeEditImage(index)">×</view>
            </view>
            <view v-if="editImages.length < MAX_IMAGES" class="thumb thumb-add" @tap="addEditImages">
              <text class="thumb-add-text">＋ 图片</text>
            </view>
          </view>
        </view>
        <view class="save-btn" :class="{ disabled: saving }" @tap="saveEdit">{{ saving ? '保存中…' : '保存' }}</view>
      </view>

      <!-- 基本信息 -->
      <view v-else class="card">
        <view class="card-title">基本信息</view>
        <view class="info-row"><text class="info-label">科目</text><text class="info-value">{{ item.subject }}</text></view>
        <view class="info-row"><text class="info-label">作业内容</text><text class="info-value">{{ item.title }}</text></view>
        <view class="info-row">
          <text class="info-label">状态</text>
          <text class="info-value">
            <text class="tag" :style="tagStyle(STATUS_COLORS[item.status])">{{ STATUS_LABELS[item.status] }}</text>
            <text v-if="item.completionType" class="tag" :style="tagStyle(COMPLETION_COLORS[item.completionType])">{{ COMPLETION_LABELS[item.completionType] }}</text>
          </text>
        </view>
        <view class="info-row">
          <text class="info-label">日期</text>
          <text class="info-value">{{ item.dates && item.dates.length ? `${item.date}（布置日），安排在 ${homeworkDates(item).join('、')} 完成` : item.date }}</text>
        </view>
        <view class="info-row">
          <text class="info-label">预计用时</text>
          <text class="info-value">{{ item.estimatedMinutes ? humanizeMinutes(item.estimatedMinutes) : '—' }}</text>
        </view>
        <view class="info-row">
          <text class="info-label">实际用时</text>
          <text class="info-value">{{ item.actualMinutes ? humanizeMinutes(item.actualMinutes) : '—' }}</text>
        </view>
        <view class="info-row">
          <text class="info-label">开始时间</text>
          <text class="info-value">{{ item.startedAt ? formatTime(item.startedAt) : '—' }}</text>
        </view>
        <view class="info-row">
          <text class="info-label">完成时间</text>
          <text class="info-value">{{ item.completedAt ? formatTime(item.completedAt) : '—' }}</text>
        </view>
        <view class="info-row"><text class="info-label">备注</text><text class="info-value">{{ item.note || '—' }}</text></view>
        <view v-if="item.redoCount" class="info-row">
          <text class="info-label">打回重做</text>
          <text class="info-value">被家长打回 {{ item.redoCount }} 次{{ item.status !== 'done' ? '，需重做完成后再交家长核对' : '' }}</text>
        </view>
      </view>

      <!-- 作业图片（只读展示，点击放大） -->
      <view v-if="!editing" class="card">
        <view class="card-title">
          作业图片
          <text v-if="images.length" class="card-title-extra">共 {{ images.length }} 张，点击可放大</text>
        </view>
        <view v-if="images.length" class="thumb-list">
          <image
            v-for="(img, index) in images"
            :key="index"
            class="thumb-img thumb-readonly"
            :src="img"
            mode="aspectFill"
            @tap="previewList(images, index)"
          />
        </view>
        <text v-else class="empty-line">暂无图片</text>
      </view>

      <!-- AI 点评 -->
      <view class="card">
        <view class="card-title">AI 点评</view>
        <text class="review-tip">拍下这份作业的完成情况上传，AI 会识别内容并把评语和优化空间保存到这条作业上。</text>

        <view class="review-actions">
          <view class="review-btn" :class="{ disabled: running }" @tap="pickPhotos">选择照片（最多 {{ MAX_PHOTOS }} 张）</view>
          <view class="review-btn review-primary" :class="{ disabled: running || !photos.length }" @tap="runReview">
            {{ running ? '点评中…' : '开始 AI 点评' }}
          </view>
        </view>

        <view v-if="photos.length" class="thumb-list">
          <view v-for="(photo, index) in photos" :key="index" class="thumb">
            <image class="thumb-img" :src="photo" mode="aspectFill" @tap="previewList(photos, index)" />
            <view v-if="!running" class="thumb-remove" @tap="removePendingPhoto(index)">×</view>
          </view>
        </view>

        <view v-if="running" class="review-running">AI 正在识别照片并撰写点评…</view>

        <view v-if="reviewResult" class="review-result">
          <text class="review-result-text">{{ reviewResult }}</text>
          <view v-for="(summary, index) in traceSummaries" :key="index" class="review-trace-item">✓ {{ summary }}</view>
        </view>

        <!-- 已保存的点评照片（落库即展示，可删除） -->
        <view v-if="item.reviewImages && item.reviewImages.length">
          <view class="feedback-label">已保存照片（{{ item.reviewImages.length }} 张）</view>
          <view class="thumb-list">
            <view v-for="(src, index) in item.reviewImages" :key="index" class="thumb">
              <image class="thumb-img" :src="src" mode="aspectFill" @tap="previewList(item.reviewImages, index)" />
              <view v-if="!running" class="thumb-remove" @tap="removeSavedPhoto(index)">×</view>
            </view>
          </view>
        </view>

        <view v-if="item.feedbackAt" class="review-existing">
          <view v-if="item.feedback" class="feedback-block">
            <view class="feedback-label">AI 评语</view>
            <text class="feedback-text">{{ item.feedback }}</text>
          </view>
          <view v-if="item.feedbackSuggestion" class="feedback-block is-suggestion">
            <view class="feedback-label">优化空间</view>
            <text class="feedback-text">{{ item.feedbackSuggestion }}</text>
          </view>
          <view class="feedback-time">点评时间 {{ formatTime(item.feedbackAt) }}</view>
        </view>
        <text v-else class="empty-line">还没有 AI 点评，上传照片试试</text>

        <!-- 这份作业积累的错题/易错词 -->
        <view v-if="mistakes.length">
          <view class="feedback-label">积累的错题（{{ mistakes.length }} 条）</view>
          <view v-for="mk in mistakes" :key="mk.id" class="mistake-item">
            <text class="mistake-tag" :class="mk.type === 'word' ? 'is-word' : 'is-problem'">
              {{ mk.type === 'word' ? '易错词' : '易错题' }}
            </text>
            <view class="mistake-body">
              <text class="mistake-content">{{ mk.content }}</text>
              <text v-if="mk.note" class="mistake-note">{{ mk.note }}</text>
            </view>
          </view>
        </view>
      </view>
    </template>
  </view>
</template>

<script setup>
import { computed, reactive, ref } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import { runAgent } from '../../agent/agent'
import { homeworkStore, mistakeStore, state } from '../../store'
import { pickImages } from '../../utils/image'
import { formatTime, humanizeMinutes } from '../../utils/date'
import {
  COMPLETION_COLORS,
  COMPLETION_LABELS,
  STATUS_COLORS,
  STATUS_LABELS,
  homeworkDates,
} from '../../utils/format'

/** 单条作业最多上传 9 张图片 */
const MAX_IMAGES = 9
/** 一次最多点评的照片数 */
const MAX_PHOTOS = 4
/** 点评照片落库上限（与后端 review_images 截断一致） */
const MAX_SAVED = 36

const STATUS_KEYS = ['todo', 'doing', 'paused', 'done']
const statusLabels = STATUS_KEYS.map((key) => STATUS_LABELS[key])

/** undefined = 加载中（缓存未命中，等后端返回）；null = 不存在；其余为作业数据 */
const item = ref(undefined)
const editing = ref(false)
const saving = ref(false)

const photos = ref([])
const running = ref(false)
const reviewResult = ref('')
const traceSummaries = ref([])
const mistakes = ref([])
const editImages = ref([])

const form = reactive({
  subject: '',
  title: '',
  statusLabel: '',
  date: '',
  estimated: '',
  actual: '',
  note: '',
})

const statusIndex = computed(() => {
  const key = STATUS_KEYS.find((key2) => STATUS_LABELS[key2] === form.statusLabel)
  return Math.max(0, STATUS_KEYS.indexOf(key))
})

const images = computed(() => item.value?.images ?? [])

let homeworkId = ''

onLoad((query) => {
  homeworkId = query?.id ?? ''
  const cached = homeworkStore.getById(homeworkId)
  if (cached) {
    item.value = cached
    loadMistakes()
    return
  }
  homeworkStore
    .refreshById(homeworkId)
    .then((fresh) => {
      item.value = fresh
      loadMistakes()
    })
    .catch(() => {
      item.value = null
    })
})

function loadMistakes() {
  if (!item.value) return
  mistakeStore
    .getByHomework(item.value.id)
    .then((items) => {
      mistakes.value = items
    })
    .catch(() => {})
}

function syncItem() {
  item.value = homeworkStore.getById(item.value.id) ?? item.value
}

function tagStyle(colors) {
  if (!colors) return {}
  return { background: colors.bg, color: colors.text }
}

function previewList(urls, index) {
  uni.previewImage({ urls, current: index, fail: () => {} })
}

function goBack() {
  if (getCurrentPages().length > 1) uni.navigateBack()
  // 栈里只有详情页（如直接打开详情）时，reLaunch 回看板（已无原生 tabBar，switchTab 不可用）
  else uni.reLaunch({ url: '/pages/index/index', fail: () => {} })
}

/* ---------------- 编辑 ---------------- */

function openEdit() {
  if (!item.value) return
  if (editing.value) {
    editing.value = false
    return
  }
  const it = item.value
  form.subject = it.subject
  form.title = it.title
  form.statusLabel = STATUS_LABELS[it.status] ?? it.status
  form.date = it.date
  form.estimated = it.estimatedMinutes != null ? String(it.estimatedMinutes) : ''
  form.actual = it.actualMinutes != null ? String(it.actualMinutes) : ''
  form.note = it.note ?? ''
  editImages.value = [...(it.images ?? [])]
  editing.value = true
}

function onStatusChange(event) {
  form.statusLabel = statusLabels[Number(event.detail.value)]
}

async function addEditImages() {
  const remaining = MAX_IMAGES - editImages.value.length
  if (remaining <= 0) return
  try {
    const picked = await pickImages(remaining)
    editImages.value = [...editImages.value, ...picked].slice(0, MAX_IMAGES)
  } catch (error) {
    uni.showToast({ title: error.message || '图片读取失败，请换一张试试', icon: 'none' })
  }
}

function removeEditImage(index) {
  editImages.value = editImages.value.filter((_, i) => i !== index)
}

async function saveEdit() {
  if (!item.value || saving.value) return
  const subject = form.subject.trim()
  const title = form.title.trim()
  if (!subject || !title || !form.date) {
    uni.showToast({ title: '科目、作业内容、日期都不能为空', icon: 'none' })
    return
  }
  const statusKey = STATUS_KEYS.find((key) => STATUS_LABELS[key] === form.statusLabel) ?? item.value.status
  const estimated = Number(form.estimated)
  const actual = Number(form.actual)
  saving.value = true
  try {
    // estimated/actualMinutes 传 null 让后端清空该字段；note 空字符串表示清空；images 传 null 表示清空全部图片
    await homeworkStore.patch(item.value.id, {
      subject,
      title,
      status: statusKey,
      date: form.date,
      estimatedMinutes: Number.isFinite(estimated) && estimated > 0 ? Math.round(estimated) : null,
      actualMinutes: Number.isFinite(actual) && actual > 0 ? Math.round(actual) : null,
      note: form.note.trim(),
      images: editImages.value.length ? editImages.value : null,
    })
    syncItem()
    editing.value = false
    uni.showToast({ title: '已保存修改', icon: 'success' })
  } catch (error) {
    uni.showToast({ title: error.message || '保存失败，请重试', icon: 'none' })
  } finally {
    saving.value = false
  }
}

/* ---------------- AI 点评 ---------------- */

async function pickPhotos() {
  if (running.value) return
  const remaining = MAX_PHOTOS - photos.value.length
  if (remaining <= 0) {
    uni.showToast({ title: `一次最多 ${MAX_PHOTOS} 张照片`, icon: 'none' })
    return
  }
  try {
    const picked = await pickImages(remaining)
    photos.value = [...photos.value, ...picked].slice(0, MAX_PHOTOS)
  } catch (error) {
    uni.showToast({ title: error.message || '图片处理失败', icon: 'none' })
  }
}

function removePendingPhoto(index) {
  photos.value = photos.value.filter((_, i) => i !== index)
}

/** 删除一张已保存的点评照片：过滤后重新 PATCH 落库 */
async function removeSavedPhoto(index) {
  if (!item.value) return
  const next = (item.value.reviewImages ?? []).filter((_, i) => i !== index)
  try {
    await homeworkStore.patch(item.value.id, { reviewImages: next })
    syncItem()
    uni.showToast({ title: '已删除该照片', icon: 'success' })
  } catch (error) {
    uni.showToast({ title: error.message || '删除失败，请检查后端服务', icon: 'none' })
  }
}

async function runReview() {
  const it = item.value
  if (!it || !photos.value.length || running.value) return
  running.value = true
  reviewResult.value = ''
  traceSummaries.value = []
  try {
    // 照片先落库（与已有点评照片合并，超出上限截断），这样即使 AI 点评失败照片也不会丢
    const merged = [...(it.reviewImages ?? []), ...photos.value].slice(-MAX_SAVED)
    try {
      await homeworkStore.patch(it.id, { reviewImages: merged })
      syncItem()
    } catch (error) {
      uni.showToast({ title: '点评照片保存失败，请检查后端服务', icon: 'none' })
    }
    const bookName = state.books.find((book) => book.id === it.bookId)?.name
    const res = await runAgent(
      `请点评这份作业：《${it.title}》（${it.subject}，id=${it.id}）。` +
        `上传的照片是这份作业的完成情况，读图后直接调用 review_homework 工具（id 参数传 ${it.id}）写入评语和优化空间；` +
        `再从照片里找出写错的内容，调用 save_mistakes 工具（id 传 ${it.id}，subject 传 ${it.subject}）积累进错题本；` +
        `最后用一两句话总结点评结论。`,
      { date: it.date, bookId: it.bookId ?? '', bookName },
      photos.value,
    )
    reviewResult.value = res.reply
    traceSummaries.value = res.trace.filter((trace) => trace.ok).map((trace) => trace.summary)
    photos.value = []
    syncItem()
    // 点评可能积累/更新了错题，刷新回显
    mistakeStore
      .getByHomework(it.id)
      .then((items) => {
        mistakes.value = items
      })
      .catch(() => {})
  } finally {
    running.value = false
  }
}
</script>

<style scoped>
.page {
  padding: 20rpx 24rpx 48rpx;
}
.center {
  padding: 160rpx 48rpx;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 24rpx;
}
.center-text {
  font-size: 26rpx;
  color: #6b7280;
}
.center-btn {
  font-size: 24rpx;
  color: #6366f1;
  background: #eef2ff;
  border-radius: 10rpx;
  padding: 14rpx 36rpx;
}

.head {
  background: #fff;
  border-radius: 20rpx;
  padding: 24rpx;
  display: flex;
  align-items: flex-start;
  gap: 16rpx;
  box-shadow: 0 2rpx 12rpx rgba(31, 41, 55, 0.06);
}
.head-main {
  flex: 1;
  min-width: 0;
}
.head-title-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12rpx;
}
.head-title {
  font-size: 32rpx;
  font-weight: 700;
  color: #111827;
  word-break: break-all;
}
.head-sub {
  display: block;
  margin-top: 12rpx;
  font-size: 22rpx;
  color: #9ca3af;
}
.head-edit {
  flex-shrink: 0;
  font-size: 24rpx;
  font-weight: 600;
  color: #6366f1;
  background: #eef2ff;
  border-radius: 10rpx;
  padding: 12rpx 24rpx;
}

.tag {
  display: inline-block;
  font-size: 20rpx;
  line-height: 1;
  padding: 8rpx 14rpx;
  border-radius: 8rpx;
  background: #f3f4f6;
  color: #6b7280;
  margin-right: 8rpx;
}

.card {
  margin-top: 20rpx;
  background: #fff;
  border-radius: 20rpx;
  padding: 24rpx;
  box-shadow: 0 2rpx 12rpx rgba(31, 41, 55, 0.06);
}
.card-title {
  font-size: 28rpx;
  font-weight: 700;
  color: #111827;
}
.card-title-extra {
  font-size: 20rpx;
  font-weight: 400;
  color: #9ca3af;
  margin-left: 12rpx;
}
.empty-line {
  display: block;
  margin-top: 16rpx;
  font-size: 24rpx;
  color: #9ca3af;
}

.info-row {
  display: flex;
  align-items: flex-start;
  gap: 16rpx;
  padding: 18rpx 0;
  border-bottom: 1rpx solid #f3f4f6;
}
.info-row:last-child {
  border-bottom: none;
}
.info-label {
  width: 140rpx;
  flex-shrink: 0;
  font-size: 24rpx;
  color: #9ca3af;
}
.info-value {
  flex: 1;
  font-size: 24rpx;
  color: #111827;
  line-height: 1.6;
  word-break: break-all;
}

.form-item {
  margin-top: 20rpx;
}
.form-item.is-half {
  flex: 1;
}
.form-row {
  display: flex;
  gap: 16rpx;
}
.form-label {
  display: block;
  font-size: 22rpx;
  color: #6b7280;
  margin-bottom: 10rpx;
}
.form-input {
  width: 100%;
  box-sizing: border-box;
  background: #f9fafb;
  border: 1rpx solid #e5e7eb;
  border-radius: 12rpx;
  padding: 16rpx 20rpx;
  font-size: 26rpx;
  color: #111827;
}
.form-picker {
  color: #111827;
}
.form-textarea {
  min-height: 100rpx;
}
.save-btn {
  margin-top: 28rpx;
  text-align: center;
  font-size: 28rpx;
  font-weight: 600;
  color: #fff;
  background: #6366f1;
  border-radius: 14rpx;
  padding: 22rpx 0;
}
.save-btn.disabled {
  opacity: 0.6;
}

.thumb-list {
  display: flex;
  flex-wrap: wrap;
  gap: 14rpx;
  margin-top: 16rpx;
}
.thumb {
  position: relative;
}
.thumb-img {
  width: 136rpx;
  height: 136rpx;
  border-radius: 12rpx;
  background: #f3f4f6;
}
.thumb-readonly {
  margin-top: 0;
}
.thumb-remove {
  position: absolute;
  top: -12rpx;
  right: -12rpx;
  width: 40rpx;
  height: 40rpx;
  line-height: 36rpx;
  text-align: center;
  font-size: 26rpx;
  color: #fff;
  background: rgba(239, 68, 68, 0.9);
  border-radius: 50%;
}
.thumb-add {
  width: 136rpx;
  height: 136rpx;
  border: 2rpx dashed #c7d2fe;
  border-radius: 12rpx;
  display: flex;
  align-items: center;
  justify-content: center;
}
.thumb-add-text {
  font-size: 22rpx;
  color: #6366f1;
}

.review-tip {
  display: block;
  margin-top: 12rpx;
  font-size: 22rpx;
  color: #9ca3af;
  line-height: 1.6;
}
.review-actions {
  display: flex;
  gap: 16rpx;
  margin-top: 20rpx;
}
.review-btn {
  flex: 1;
  text-align: center;
  font-size: 24rpx;
  font-weight: 600;
  color: #374151;
  background: #f3f4f6;
  border-radius: 12rpx;
  padding: 18rpx 0;
}
.review-primary {
  background: #6366f1;
  color: #fff;
}
.review-btn.disabled {
  opacity: 0.55;
}
.review-running {
  margin-top: 20rpx;
  font-size: 24rpx;
  color: #1d4ed8;
  background: #eff6ff;
  border-radius: 12rpx;
  padding: 18rpx 20rpx;
}
.review-result {
  margin-top: 20rpx;
  background: #f9fafb;
  border-radius: 12rpx;
  padding: 20rpx;
}
.review-result-text {
  font-size: 24rpx;
  color: #111827;
  line-height: 1.7;
  white-space: pre-wrap;
}
.review-trace-item {
  margin-top: 10rpx;
  font-size: 22rpx;
  color: #15803d;
}

.feedback-label {
  margin-top: 24rpx;
  font-size: 22rpx;
  font-weight: 600;
  color: #6b7280;
}
.review-existing {
  margin-top: 8rpx;
}
.feedback-block {
  margin-top: 16rpx;
  background: #f9fafb;
  border-radius: 12rpx;
  padding: 18rpx;
}
.feedback-block.is-suggestion {
  background: #fffbeb;
}
.feedback-text {
  display: block;
  margin-top: 10rpx;
  font-size: 24rpx;
  color: #111827;
  line-height: 1.7;
  white-space: pre-wrap;
}
.feedback-time {
  margin-top: 14rpx;
  font-size: 20rpx;
  color: #9ca3af;
}

.mistake-item {
  display: flex;
  align-items: flex-start;
  gap: 12rpx;
  margin-top: 14rpx;
}
.mistake-tag {
  font-size: 20rpx;
  line-height: 1;
  padding: 8rpx 12rpx;
  border-radius: 8rpx;
  flex-shrink: 0;
  margin-top: 4rpx;
}
.mistake-tag.is-word {
  background: #e0e7ff;
  color: #4338ca;
}
.mistake-tag.is-problem {
  background: #ffedd5;
  color: #c2410c;
}
.mistake-body {
  display: flex;
  flex-direction: column;
  gap: 6rpx;
}
.mistake-content {
  font-size: 24rpx;
  color: #111827;
  line-height: 1.5;
  word-break: break-all;
}
.mistake-note {
  font-size: 22rpx;
  color: #9ca3af;
  line-height: 1.5;
}
</style>

<script setup>
import { onLaunch, onShow, onHide } from '@dcloudio/uni-app'
import { bookStore, homeworkStore } from './store'

onLaunch(() => {
  // 启动即拉取孩子/作业本与当天数据，两个 tab 页共享同一份 store
  bookStore
    .refresh()
    .then(() => {
      const bookId = homeworkStore.currentBookId
      if (bookId) homeworkStore.refreshDateCounts(bookId)
    })
    .catch((error) => {
      console.error('初始化数据失败', error)
    })
})

onShow(() => {})
onHide(() => {})
</script>

<style>
/* 全局公共样式 */
page {
  background: #f5f6fb;
  font-size: 28rpx;
  color: #1f2937;
}
</style>

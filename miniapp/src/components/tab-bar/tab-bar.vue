<template>
  <view class="tabbar">
    <view
      v-for="tab in TABS"
      :key="tab.key"
      class="tabbar-item"
      @tap="switchTo(tab)"
    >
      <image class="tabbar-icon" :src="current === tab.key ? tab.activeIcon : tab.icon" mode="aspectFit" />
      <text class="tabbar-label" :class="{ 'is-active': current === tab.key }">{{ tab.label }}</text>
    </view>
  </view>
</template>

<script setup>
/** 自定义底部导航：替代原生 tabBar（页面内组件，弹窗可覆盖） */
const props = defineProps({
  /** 当前页标识：index / chat */
  current: { type: String, required: true },
})

const TABS = [
  {
    key: 'index',
    label: '作业看板',
    url: '/pages/index/index',
    icon: '/static/tab-board.png',
    activeIcon: '/static/tab-board-active.png',
  },
  {
    key: 'chat',
    label: 'AI 小管家',
    url: '/pages/chat/chat',
    icon: '/static/tab-chat.png',
    activeIcon: '/static/tab-chat-active.png',
  },
]

function switchTo(tab) {
  if (tab.key === props.current) return
  // 无原生 tabBar 后 switchTab 不可用，reLaunch 与原生 tab 切换语义一致
  // （store 是全局单例，孩子/日期/聊天记录切换后都保留）
  uni.reLaunch({ url: tab.url, fail: () => {} })
}
</script>

<style scoped>
.tabbar {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 90;
  display: flex;
  background: #fff;
  border-top: 1rpx solid #f3f4f6;
  padding-bottom: env(safe-area-inset-bottom);
}
.tabbar-item {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4rpx;
  padding: 14rpx 0 10rpx;
}
.tabbar-item:active {
  opacity: 0.75;
}
.tabbar-icon {
  width: 48rpx;
  height: 48rpx;
}
.tabbar-label {
  font-size: 20rpx;
  color: #9ca3af;
}
.tabbar-label.is-active {
  color: #6366f1;
  font-weight: 600;
}
</style>

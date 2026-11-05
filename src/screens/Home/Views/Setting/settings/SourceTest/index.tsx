import { memo } from 'react'
import SourceTest from '../Basic/SourceTest'
import ErrorBoundary from '@/components/common/ErrorBoundary'

export default memo(() => {
  /*
    2026-11-03 用户：「音源测试界面直接打不开」。
    这个页面之前一旦渲染报错，React 会卸载整棵树 → 白屏且没有任何提示。
    外面套一层错误边界：真出错时把**错误信息**直接显示在页面上（同时打到控制台），
    这样能立刻定位到是哪个组件/哪一行为空，而不是"打不开"。
  */
  return (
    <ErrorBoundary title="音源测试界面渲染失败">
      <SourceTest standalone />
    </ErrorBoundary>
  )
})

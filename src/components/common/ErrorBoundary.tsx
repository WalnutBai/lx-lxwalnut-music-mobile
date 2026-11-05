import { Component, type ReactNode } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'

import Text from './Text'

interface Props {
  children: ReactNode
  /** 出错时显示的标题（默认「这个界面出错了」） */
  title?: string
}

interface State {
  error: Error | null
  info: string
}

export default class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, info: '' }

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error }
  }

  componentDidCatch(error: Error, info: { componentStack?: string | null }) {
    this.setState({ info: info?.componentStack ?? '' })
    console.error('[ErrorBoundary] 渲染失败：', error?.message, error?.stack, info?.componentStack)
  }

  render() {
    const { error, info } = this.state
    if (!error) return this.props.children
    return (
      <ScrollView style={styles.root} contentContainerStyle={styles.content}>
        <Text size={15} color="#ff6b6b" style={styles.title}>
          {this.props.title ?? '这个界面出错了'}
        </Text>
        <Text size={12} color="#ffb3b3" style={styles.block}>
          {error.message || String(error)}
        </Text>
        {error.stack ? (
          <Text size={10} color="#9a9a9a" style={styles.block}>
            {error.stack}
          </Text>
        ) : null}
        {info ? (
          <Text size={10} color="#7a7a7a" style={styles.block}>
            {info}
          </Text>
        ) : null}
        <View style={styles.spacer} />
      </ScrollView>
    )
  }
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { padding: 16 },
  title: { marginBottom: 10, fontWeight: '600' },
  block: { marginBottom: 12 },
  spacer: { height: 40 },
})

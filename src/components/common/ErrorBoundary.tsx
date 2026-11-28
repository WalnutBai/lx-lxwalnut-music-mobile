import { Component, Fragment, type ReactNode } from 'react'
import { Pressable, ScrollView, StyleSheet, View } from 'react-native'

import Text from './Text'

interface Props {
  children: ReactNode

  title?: string
}

interface State {
  error: Error | null
  info: string
  retryKey: number
}

export default class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, info: '', retryKey: 0 }

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error }
  }

  componentDidCatch(error: Error, info: { componentStack?: string | null }) {
    this.setState({ info: info?.componentStack ?? '' })
    console.error(
      '[UI][error_boundary] render_failed:',
      error?.message,
      error?.stack,
      info?.componentStack
    )
  }

  handleRetry = () => {
    this.setState((prev) => ({ error: null, info: '', retryKey: prev.retryKey + 1 }))
  }

  render() {
    const { error, info, retryKey } = this.state
    if (!error) return <Fragment key={retryKey}>{this.props.children}</Fragment>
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
        <Pressable onPress={this.handleRetry} style={styles.retry}>
          <Text size={13} color="#ffffff">
            重试
          </Text>
        </Pressable>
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
  retry: {
    alignSelf: 'flex-start',
    paddingHorizontal: 18,
    paddingVertical: 9,
    borderRadius: 8,
    backgroundColor: '#ff6b6b',
  },
  spacer: { height: 40 },
})

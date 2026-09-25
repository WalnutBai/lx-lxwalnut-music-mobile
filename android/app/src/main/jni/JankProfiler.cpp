// JS 线程卡死取证：Hermes 采样剖析器的 JNI 桥。
// enable/disable 是静态方法，作用于进程内全部 Hermes runtime；
// dumpSampledTraceToFile 输出 Hermes trace JSON（traceEvents/samples/stackFrames）。
// 停止序列必须 dump 在前、disable 在后（与 RN 开发者菜单流程一致），
// 顺序颠倒会导致 dump 出的样本为空。
// 只跨 STL 边界传 std::string，不传流对象，避免静态/共享 libc++ 布局差异。
#include <jni.h>
#include <string>
#include <hermes/hermes.h>

extern "C" JNIEXPORT void JNICALL
Java_com_lxwalnut_music_mobile_jankprofiler_JankProfilerModule_nativeStartSamplingProfiler(
    JNIEnv *, jclass) {
  facebook::hermes::HermesRuntime::enableSamplingProfiler();
}

extern "C" JNIEXPORT void JNICALL
Java_com_lxwalnut_music_mobile_jankprofiler_JankProfilerModule_nativeStopSamplingProfiler(
    JNIEnv *env, jclass, jstring path) {
  if (path == nullptr) {
    facebook::hermes::HermesRuntime::disableSamplingProfiler();
    return;
  }
  const char *chars = env->GetStringUTFChars(path, nullptr);
  if (chars == nullptr) return;
  facebook::hermes::HermesRuntime::dumpSampledTraceToFile(std::string(chars));
  facebook::hermes::HermesRuntime::disableSamplingProfiler();
  env->ReleaseStringUTFChars(path, chars);
}

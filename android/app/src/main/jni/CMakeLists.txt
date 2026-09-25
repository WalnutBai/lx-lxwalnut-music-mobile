cmake_minimum_required(VERSION 3.22)
project(jankprofiler)

set(CMAKE_CXX_STANDARD 17)

add_library(jankprofiler SHARED JankProfiler.cpp)

find_package(hermes-engine REQUIRED CONFIG)

target_link_libraries(jankprofiler PRIVATE hermes-engine::libhermes android log)

# hermes.h 依赖 <jsi/jsi.h>，头文件在 ReactCommon 源码树里
target_include_directories(jankprofiler PRIVATE
  "${NODE_MODULES_DIR}/react-native/ReactCommon/jsi"
)

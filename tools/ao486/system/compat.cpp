#include <pthread.h>
#include <sched.h>
#include <stddef.h>

extern "C" int pthread_getaffinity_np(pthread_t thread, size_t cpusetsize, cpu_set_t* cpuset) {
  (void)thread;
  (void)cpusetsize;
  (void)cpuset;
  return 0;
}

extern "C" int pthread_setaffinity_np(pthread_t thread, size_t cpusetsize, const cpu_set_t* cpuset) {
  (void)thread;
  (void)cpusetsize;
  (void)cpuset;
  return 0;
}

extern "C" int sched_getcpu(void) {
  return 0;
}

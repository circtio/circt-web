// The browser controls CPU assignment. Verilator's optional affinity code
// is disabled at runtime. Report the platform limitation to the linker stubs.
#include <pthread.h>
#include <sched.h>
#include <errno.h>
extern "C" int pthread_getaffinity_np(pthread_t, size_t, cpu_set_t*) { return ENOSYS; }
extern "C" int pthread_setaffinity_np(pthread_t, size_t, const cpu_set_t*) { return ENOSYS; }
extern "C" int sched_getcpu() { return 0; }

let online = true;

export function getIsOnline() {
  return online;
}

export function setIsOnline(value: boolean) {
  const reconnected = !online && value;
  online = value;
  if (reconnected) {
    void import('@/lib/offline/verseRepair').then(m => m.repairCachedBibles()).catch(() => {});
  }
}

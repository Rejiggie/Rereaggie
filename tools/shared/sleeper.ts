/** Loaded into the program that is checked: at a word from outside it stands still, as all does while a computer sleeps. */
process.on('message', (asked: { sleep?: number }) => {
  if (asked.sleep) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, asked.sleep);

  global.gc?.();
  process.send?.({
    memory: process.memoryUsage().heapUsed,
    sockets: process.getActiveResourcesInfo().filter(name => name === 'TCPSocketWrap').length,
  });
});

process.on('disconnect', () => process.exit());

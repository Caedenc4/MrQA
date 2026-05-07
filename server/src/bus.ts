import { EventEmitter } from 'node:events';

// In-process pub/sub for live session events
class Bus {
  private emitters = new Map<string, EventEmitter>();

  for(channel: string): EventEmitter {
    let e = this.emitters.get(channel);
    if (!e) {
      e = new EventEmitter();
      e.setMaxListeners(50);
      this.emitters.set(channel, e);
    }
    return e;
  }

  publish(channel: string, event: string, data: unknown) {
    this.for(channel).emit('msg', { event, data });
  }

  subscribe(channel: string, fn: (msg: { event: string; data: unknown }) => void) {
    this.for(channel).on('msg', fn);
    return () => this.for(channel).off('msg', fn);
  }
}

export const bus = new Bus();

import { describe, expect, it } from 'vitest'
import { ProjectTabs, type TabChannel } from './projectTabs'

/** In-memory stand-in for BroadcastChannel: delivers every message to all other channels of the same name. */
class Bus {
  private channels = new Map<string, Set<FakeChannel>>()
  open(name: string): TabChannel {
    const channel = new FakeChannel(this, name)
    const set = this.channels.get(name) ?? new Set<FakeChannel>()
    set.add(channel)
    this.channels.set(name, set)
    return channel
  }
  deliver(from: FakeChannel, name: string, data: unknown): void {
    for (const channel of this.channels.get(name) ?? []) {
      if (channel !== from) channel.receive(data)
    }
  }
  remove(channel: FakeChannel, name: string): void {
    this.channels.get(name)?.delete(channel)
  }
}

class FakeChannel implements TabChannel {
  private listeners = new Set<(event: MessageEvent) => void>()
  constructor(
    private bus: Bus,
    private name: string,
  ) {}
  postMessage(message: unknown): void {
    this.bus.deliver(this, this.name, message)
  }
  addEventListener(_type: 'message', listener: (event: MessageEvent) => void): void {
    this.listeners.add(listener)
  }
  removeEventListener(_type: 'message', listener: (event: MessageEvent) => void): void {
    this.listeners.delete(listener)
  }
  close(): void {
    this.bus.remove(this, this.name)
  }
  receive(data: unknown): void {
    for (const listener of this.listeners) listener({ data } as MessageEvent)
  }
}

describe('ProjectTabs', () => {
  it('reports another tab on the same project and forgets it when it leaves', () => {
    const bus = new Bus()
    let firstOpen = false
    let secondOpen = false
    const first = new ProjectTabs('p', (open) => (firstOpen = open), (name) => bus.open(name))
    const second = new ProjectTabs('p', (open) => (secondOpen = open), (name) => bus.open(name))
    try {
      first.start()
      second.start()
      expect(firstOpen).toBe(true)
      expect(secondOpen).toBe(true)
      second.dispose()
      expect(firstOpen).toBe(false)
    } finally {
      first.dispose()
      second.dispose()
    }
  })

  it('does not report a tab for another project', () => {
    const bus = new Bus()
    let open = false
    const first = new ProjectTabs('one', (value) => (open = value), (name) => bus.open(name))
    const second = new ProjectTabs('two', () => {}, (name) => bus.open(name))
    try {
      first.start()
      second.start()
      expect(open).toBe(false)
    } finally {
      first.dispose()
      second.dispose()
    }
  })

  it('works without BroadcastChannel', () => {
    let open = false
    const tabs = new ProjectTabs('p', (value) => (open = value), () => null)
    tabs.start()
    tabs.dispose()
    expect(open).toBe(false)
  })
})

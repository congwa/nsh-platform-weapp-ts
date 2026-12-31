// 收集更新的耗时。`setUpdatePerformanceListener` 只报告调用它的那个实例，
// 所以外面每一层组件和页面都装上：把它放在要测的内容里面，发给那些实例的更新都收得到。
Component({
  properties: { props: Object, command: Object },
  observers: {
    command(command) {
      if (!command || command.name !== 'take') return
      this.triggerEvent('event', { name: 'taken', data: { supported: this.hosts.length > 0, records: this.records.splice(0) } })
    },
  },
  lifetimes: {
    created() {
      this.hosts = []
      this.records = []
    },
    attached() {
      const found = []
      for (let host = this.outer(this); host && !found.includes(host); host = this.outer(host)) found.push(host)
      const page = typeof getCurrentPages === 'function' ? getCurrentPages().slice(-1)[0] : null
      if (page && !found.includes(page)) found.push(page)
      this.hosts = found.filter((host) => typeof host.setUpdatePerformanceListener === 'function')
      for (const host of this.hosts) {
        host.setUpdatePerformanceListener({ withDataPaths: false }, (r) => {
          this.records.push({ id: r.updateProcessId, parent: r.parentUpdateProcessId === undefined ? null : r.parentUpdateProcessId, merged: !!r.isMergedUpdate, pending: r.pendingStartTimestamp, start: r.updateStartTimestamp, end: r.updateEndTimestamp })
        })
      }
    },
    detached() {
      for (const host of this.hosts.splice(0)) host.setUpdatePerformanceListener({}, null)
    },
  },
  methods: {
    outer: (host) => (typeof host.selectOwnerComponent === 'function' ? host.selectOwnerComponent() : null),
  },
})

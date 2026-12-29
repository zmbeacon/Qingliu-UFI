// Offline demo fixture. The production traffic module never imports this file.
const MiB = 1024 * 1024
const mac = i => '02:00:00:00:00:' + String(i + 1).padStart(2, '0')
const ip = i => '192.0.2.' + (i + 10)
const hostname = i => ['示例平板', '示例电脑', '示例手机', '示例电视', '示例游戏机', '示例音箱'][i]
const list = fn => Object.fromEntries(Array.from({ length: 6 }, (_, i) => [mac(i), fn(i)]))
const day = (now, offset) => {
  const d = new Date(now)
  d.setDate(d.getDate() + offset)
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].join('-')
}
const volume = (i, offset) => ({
  up: ((i + offset * 3 + 2) % 23 + 1) * MiB,
  down: ((i * 31 + offset * 53 + 7) % 291 + 9) * MiB
})

export function fakeTraffic(kind) {
  const now = Date.now()
  const mtime = now - 15000
  let body
  if (kind === 'engine') {
    body = {
      ts: Math.floor(mtime / 1000),
      conntrack: 1, acct: 1,
      summary: {
        sysDeltaBytes: 1240 * MiB, devDeltaBytes: 1130 * MiB,
        ctLocalDeltaTxBytes: 13 * MiB, ctLocalDeltaRxBytes: 62 * MiB, degraded: 0
      },
      devices: list(i => ({
        online: i < 4 ? 1 : 0, hostname: hostname(i), ip: ip(i),
        ip6s: i % 2 ? [] : ['2001:db8::' + (i + 1)], connType: i === 1 ? 'LAN' : 'WiFi',
        wUp: [13, 51, 66, 18, 7, 5][i] * MiB, wDn: [201, 340, 97, 279, 44, 9][i] * MiB,
        txBytes: (100 + i * 3) * MiB, rxBytes: (700 + i * 5) * MiB,
        txRateBps: i < 4 ? (14 + i * 8) * 1024 : 0, rxRateBps: i < 4 ? (43 + i * 98) * 1024 : 0,
        cntTcp: i < 4 ? 25 - i * 2 : 0, cntUdp: i < 4 ? i * 7 : 0, cntOther: 0
      }))
    }
  } else if (kind === 'daily') {
    body = Object.fromEntries(Array.from({ length: 45 }, (_, n) => {
      const devices = list(i => volume(i, n))
      const wan = Object.values(devices).reduce((t, d) => ({up: t.up + d.up, down: t.down + d.down}), {up: 2 * MiB, down: 17 * MiB})
      return [day(now, -n), { ...devices, __wan__: wan }]
    }))
  } else if (kind === 'snapshots') {
    body = Array.from({ length: 8 }, (_, n) => {
      const devices = list(i => {
        const {up, down} = volume(i, n + 3)
        return {up, down, total: up + down, ip: ip(i), name: hostname(i)}
      })
      const deviceTotal = Object.values(devices).reduce((t, d) => t + d.total, 0)
      return {
        id: 'demo-' + n, time: mtime - n * 86400000, label: '示例记录 ' + (n + 1),
        by: n % 2 ? 'auto' : 'manual', reset: n === 1 || n === 5, full: n % 3 === 0,
        fromDay: day(now, -n - 2), toDay: day(now, -n),
        sysDelta: {total: deviceTotal + MiB, deviceTotal, unattr: MiB}, devices
      }
    })
  } else if (kind === 'stats') {
    body = list(i => ({
      hostname: hostname(i), ip: ip(i), firstSeen: mtime - 8 * 86400000, lastSeen: mtime - i * 3600000,
      totalUp: (18 + i * 3) * MiB, totalDown: (115 + i * 74) * MiB, curUp: 2 * MiB, curDown: 10 * MiB,
      speedUp: (8 + i * 5) * 1024, speedDown: (24 + i * 8) * 1024
    }))
  } else throw Error('演示中没有此种旧报表。')
  return { text: JSON.stringify(body), mtime }
}

export function fakeTrafficPrefs() {
  return {
    settings: JSON.stringify({refreshSeconds:2.5, logRetentionDays:7, snapshotRetentionDays:90,
      dailyEnabled:true, dailyHour:1, dailyMinute:15, monthlyEnabled:false, monthlyDay:1,
      monthlyHour:2, resetAfterArchive:false}),
    ipv6: JSON.stringify({ enabled:false })
  }
}

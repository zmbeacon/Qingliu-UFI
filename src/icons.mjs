// 专用线性图标，均为本项目绘制。
const shapes={
 wave:'M2 13h4l3-9 5 16 3-10 2 3h3',
 network:'M2 7.8Q12-.4 22 7.8M5 11.5q7-6 14 0M8.5 15.2Q12 12 15.5 15.2M12 19h.01',
 state:'M3 4h18v15H3zM4 12h4l2-5 4 10 2-5h4',
 traffic:'M4 19V9m5 10V4m6 15V8m5 11V1',
 tools:'M20 6a6 6 0 0 1-7 7l-7.5 7.5a2 2 0 0 1-3-3L10 10a6 6 0 0 1 8-7l-4 4 2.5 2.5Z',
 tune:'M4 6h3m6 0h7M4 18h7m6 0h3M4 12h9m5 0h2M7 6a3 3 0 1 0 6 0 3 3 0 0 0-6 0M11 18a3 3 0 1 0 6 0 3 3 0 0 0-6 0M13 12a2.5 2.5 0 1 0 5 0 2.5 2.5 0 0 0-5 0',
 help:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM9 9c0-5 9-3.5 5.5.5L12 12v1m0 4h.01',
 down:'M5 9l7 7 7-7',close:'M5 5l14 14M19 5 5 19',
 arrow:'M4 12h15m-6-6 6 6-6 6',
 energy:'M14 2 5 14h6l-1 8 9-12h-6Z',
 home:'M3 11l9-8 9 8m-2-1v10h-5v-6h-4v6H5V10',
 record:'M12 2a8 8 0 0 1 8 8c0 5-8 12-8 12S4 15 4 10a8 8 0 0 1 8-8Zm3 8a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
 file:'M5 3h9l5 5v13H5zM14 3v6h5M9 12h6M9 16h5',
 safe:'M12 2 3 6v6q1 7 9 10 8-3 9-10V6Zm-4 10 3 3 5-6',
 pause:'M7 5v14M17 5v14',play:'M7 4l12 8-12 8Z',
 sample:'M20 6v5h-5M4 18v-5h5M20 11a8 8 0 0 0-14-5M4 13a8 8 0 0 0 14 5'
}
export function icon(key,size=18){
 return `<svg class="ql-ico" aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="${shapes[key]||shapes.wave}"/></svg>`
}

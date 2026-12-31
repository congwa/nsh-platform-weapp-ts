// 生成 `nsh-node` 组件的 WXML。
//
// 每个节点一个组件实例太贵，而 WXML 的模板不能递归，所以把模板展开若干层，
// 一个组件实例画 LEVELS 层节点，更深的交给下一个实例。
// 拖动的节点自己接住移动（外面不再滚动）；只听不拦的由页面统一收集。
// 点击和触摸只在实例最外面的节点上绑定，靠冒泡收集，真正的目标由 `data-i` 给出。

/** 和 `src/runtime/core/tree.ts` 的 `LEVELS` 一致。 */
export const LEVELS = 10
/** 段落里嵌套的文字最多这么多层。 */
const SPANS = 6

const TOUCH = 'bindtap="onTap" bindtouchstart="onTouchStart" bindtouchend="onTouchEnd" bindtouchcancel="onTouchCancel"'
const ARIA = 'aria-role="{{n.y.r}}" aria-label="{{n.y.l}}" aria-hidden="{{n.y.h}}" aria-checked="{{n.y.c}}" aria-disabled="{{n.y.d}}" aria-selected="{{n.y.s}}" aria-expanded="{{n.y.e}}" aria-haspopup="{{n.y.p}}" aria-valuenow="{{n.y.n}}" aria-valuemin="{{n.y.m}}" aria-valuemax="{{n.y.x}}" aria-valuetext="{{n.y.t||\'\'}}" aria-pressed="{{n.y.a||\'\'}}" aria-current="{{n.y.u||\'\'}}" aria-busy="{{!!n.y.b}}" aria-invalid="{{!!n.y.i}}"'
/** 图片、输入框这些很少写无障碍属性的元素。 */
const LABEL = 'aria-role="{{n.y?n.y.r:\'\'}}" aria-label="{{n.y?n.y.l:\'\'}}" aria-hidden="{{n.y?n.y.h:false}}"'
/** 输入框的名字和无效由字段自己给。 */
const INPUT = ['role r', 'disabled d', 'expanded e', 'haspopup p', 'valuenow n', 'valuemin m', 'valuemax x', 'valuetext t'].map((pair) => pair.split(' ')).map(([name, key]) => `aria-${name}="{{n.y&&n.y.${key}!==undefined?n.y.${key}:''}}"`).join(' ')
const ID = 'data-i="{{n.i}}"'
const FIELD = `${INPUT} aria-label="{{n.f.al}}" aria-invalid="{{!!n.f.iv}}" value="{{n.f.v}}" placeholder="{{n.f.ph}}" placeholder-style="{{n.f.pc}}" maxlength="{{n.f.mx}}" disabled="{{n.f.ro}}" focus="{{n.f.fo}}" selection-start="{{n.f.ss}}" selection-end="{{n.f.se}}" confirm-type="{{n.f.cf}}" confirm-hold="{{n.f.kh}}" adjust-position="{{n.f.ap}}" hold-keyboard="{{n.f.hk}}" cursor-spacing="16" class="f" style="{{n.f.z}}" ${ID} bindinput="onInput" bindfocus="onFocus" bindblur="onBlur" bindconfirm="onConfirm" bindselectionchange="onSelection"`

/** 输入框的属性多，各层共用一份。 */
const field = `<template name="f"><textarea wx:if="{{n.f.b}}" ${FIELD} auto-height="{{n.f.ah}}" show-confirm-bar="{{false}}" disable-default-padding="{{true}}" bindlinechange="onLines"/><input wx:else ${FIELD} type="{{n.f.y}}" password="{{n.f.pw}}" cursor-color="{{n.f.cc}}"/></template>`

const span = (level: number) => (level > SPANS ? '' : `<template is="u${level}" wx:for="{{n.o}}" wx:key="*this" data="{{n:n.c[item]}}"/>`)
const inline = `<block wx:if="{{n.x}}">{{n.x}}</block>${span(1)}`

function template(level: number) {
  const events = level === 1 ? ` ${TOUCH}` : ''
  const base = (name = 'v') => `id="n{{n.i}}" class="${name}" style="{{n.s}}" ${ID} catchtouchmove="{{n.g?'onTouchMove':''}}"${events}`
  const kids = level < LEVELS ? `<template is="n${level + 1}" wx:for="{{n.o}}" wx:key="*this" data="{{n:n.c[item]}}"/>` : '<nsh-node wx:for="{{n.o}}" wx:key="*this" n="{{n.c[item]}}"/>'
  const slop = `<view wx:if="{{n.q}}" class="q" style="{{n.q}}" ${ID}/>`
  const media = `class="a" ${ID}`
  return `<template name="n${level}">
<view wx:if="{{n.k==='v'}}" ${base()}>${slop}${kids}</view>
<text wx:elif="{{n.k==='t'}}" ${base('t')}>${inline}</text>
<view wx:elif="{{n.k==='a'}}" ${base()} ${ARIA}>${slop}${kids}</view>
<view wx:elif="{{n.k==='m'}}" ${base()} ${LABEL}><image wx:if="{{n.m.p}}" ${media} src="{{n.m.p}}" mode="{{n.m.r}}"/><view wx:if="{{n.m.t}}" ${media} style="{{n.m.t}}"/><image wx:if="{{n.m.u}}" ${media} style="{{n.m.z}}" src="{{n.m.u}}" mode="{{n.m.m}}" bindload="onImageLoad" binderror="onImageError"/>${kids}</view>
<scroll-view wx:elif="{{n.k==='s'}}" ${base('v s')} ${LABEL} aria-busy="{{!!(n.y&&n.y.b)}}" scroll-x="{{n.e.x}}" scroll-y="{{n.e.y}}" scroll-left="{{n.e.l}}" scroll-top="{{n.e.t}}" scroll-with-animation="{{n.e.a}}" enhanced="{{true}}" using-sticky="{{true}}" bounces="{{n.e.b}}" show-scrollbar="{{n.e.h}}" paging-enabled="{{n.e.p}}" fast-deceleration="{{n.e.d}}" refresher-enabled="{{n.e.r}}" refresher-triggered="{{n.e.f}}" refresher-threshold="{{n.e.n}}" refresher-default-style="{{n.e.o}}" bindscroll="onScroll" binddragstart="onDragStart" binddragend="onDragEnd" bindrefresherpulling="onPull" bindrefresherrefresh="onRefresh"><view id="w{{n.i}}" class="v {{n.h?'wh':'w'}}" style="{{n.w}}" ${ID}>${kids}<view wx:if="{{n.z}}" id="z{{n.i}}" class="v" style="{{n.z}}"/></view></scroll-view>
<text wx:elif="{{n.k==='A'}}" ${base('t')} ${ARIA}>${inline}</text>
<view wx:elif="{{n.k==='T'}}" ${base('t')} ${LABEL}><text user-select="{{!!n.z}}" ${ID}>${inline}</text></view>
<view wx:elif="{{n.k==='b'}}" ${base('t')}><block wx:for="{{n.o}}" wx:key="*this"><text wx:if="{{n.c[item].k==='x'}}" user-select="{{!!n.z}}" ${ID}>{{n.c[item].x}}</text><template wx:elif="{{n.c[item].k==='u'}}" is="u1" data="{{n:n.c[item]}}"/><nsh-node wx:else n="{{n.c[item]}}"/></block></view>
<view wx:elif="{{n.k==='f'}}" ${base('v i')}><template wx:if="{{n.f}}" is="f" data="{{n:n}}"/>${kids}</view>
<view wx:elif="{{n.k==='c'}}" ${base()} ${LABEL}><canvas type="2d" id="c{{n.i}}" ${media}/>${kids}</view>
<view wx:elif="{{n.k==='d'}}" ${base()}><video wx:if="{{n.d.u}}" id="d{{n.i}}" ${media} src="{{n.d.u}}" poster="{{n.d.p}}" muted="{{n.d.m}}" loop="{{n.d.l}}" autoplay="{{n.d.a}}" controls="{{n.d.c}}" show-center-play-btn="{{false}}" object-fit="{{n.d.o}}" bindloadedmetadata="onVideo" bindtimeupdate="onVideo" bindpause="onVideo" bindwaiting="onVideo" bindended="onVideo" binderror="onVideo"/>${kids}</view>
<view wx:elif="{{n.k==='n'}}" ${base()} ${LABEL}><nsh-native wx:if="{{n.p}}" name="{{n.p.t}}" props="{{n.p.p}}" command="{{n.p.c}}" ${ID} bindnative="onNative" bindsize="onNativeSize"/>${kids}</view>
</template>`
}

const spans = (level: number) => `<template name="u${level}"><block wx:if="{{n.k==='x'}}">{{n.x}}</block><text wx:else id="n{{n.i}}" style="{{n.s}}" ${ID}><block wx:if="{{n.x}}">{{n.x}}</block>${span(level + 1)}</text></template>`

/** `nsh-node/index.wxml` */
export function nodeWxml() {
  const parts = ['<!-- 由 src/cli/wxml.ts 生成 -->', '<template is="n1" data="{{n:n}}"/>', field]
  for (let level = 1; level <= LEVELS; level++) parts.push(template(level))
  for (let level = 1; level <= SPANS; level++) parts.push(spans(level))
  return parts.join('\n') + '\n'
}

/** `nsh-native/index.wxml`：按名字选应用登记的小程序组件。 */
export function nativeWxml(names: string[]) {
  const items = names.map((name, i) => `<c${i} wx:${i ? 'elif' : 'if'}="{{name===${JSON.stringify(name).replace(/"/g, "'")}}}" class="native" props="{{props}}" command="{{command}}" bindevent="onEvent" bindsize="onSize"/>`)
  return `<!-- 由 src/cli/wxml.ts 生成 -->\n${items.join('\n')}\n`
}

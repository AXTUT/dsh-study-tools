/** Host plugin mounted only by the study preset. */
import { DS_TOOLS_PROTOCOL, PROTOCOL_SECTION_NAME, PROTOCOL_SECTION_ORDER } from './lib/protocol.js'

export const name = 'dsh-study-tools'
export const inject = ['systemPrompt']

const MEDIA_AVAILABILITY = `\n## 本发行的配图能力（覆盖上文的图片工具调用说明）\n\n- 本预设不注册图片搜索或 KIE 生图工具。配图格式保留供已有卡片使用；不要为此调用其他工具或外部服务，也不要编造链接或声称已生成。\n- 需要配图时优先使用文本描述，或者用函数图、表格表达；卡片中的外部网址由用户逐项决定是否打开。\n`

export function apply(ctx) {
  ctx.effect(() => ctx.systemPrompt.section({
    name: PROTOCOL_SECTION_NAME,
    order: PROTOCOL_SECTION_ORDER,
    text: DS_TOOLS_PROTOCOL + MEDIA_AVAILABILITY,
  }))
}

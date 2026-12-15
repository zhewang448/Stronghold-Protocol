# 扩展版的 AI 策略

本库从源码运行和使用发行包时都采用内置机器人。默认策略为 `legacy`，可选 `ioleta`、`adaptive` 或 `ioleta-adaptive`。配置和测试方法见[策略开发说明](BOT_STRATEGIES.md)。

## 旧配置如何处理

仓库包含 `server/release-without-llm` 标记。`server/match/llmGate.js` 检查这个标记，`server/match/botStrategies.js` 把旧配置中的 `SP_BOT_STRATEGY=external` 映射到 `legacy`。给本库游戏服务设置 `SP_EXTERNAL_AI_*` 或 `SP_LLM_*` 不会启用外部模型。

## 历史资料

[外部 AI 协议](EXTERNAL_AI.md)和[顾问策略](AI-STRATEGY.md)记录了早期开发接口、策略依据和试验方法。查旧版示例可读[当时的中文说明](https://github.com/zhewang448/Stronghold-Protocol/blob/f2582f02b1fb0ec57957e58227e9464ed0db67be/docs/EXTERNAL_AI_ZH.md)。要核对本库实际启用的策略，请运行以下命令。

```sh
node --input-type=module -e "import { getBotStrategy } from './server/match/botStrategies.js'; console.log(getBotStrategy('external').id)"
```

输出应为 `legacy`。

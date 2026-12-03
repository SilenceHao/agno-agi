export const definitions = {
  agent: {
    title: "智能体", group: "智能能力", icon: "agent", color: "#b4a4f4", description: "使用当前智能体的模型与提示词生成回答",
    defaults: () => ({ prompt: "请根据以下内容回答：\n{{input}}\n\n上游结果：\n{{previous}}", deep_thinking: false }),
    outputs: [{ id: "output", label: "回答文本" }],
    summary: (config) => config.deep_thinking ? "深度思考 · 文本生成" : "文本生成",
    validate: (config) => !config.prompt?.trim() ? "请输入提示词" : config.prompt.length > 12000 ? "提示词不能超过 12000 字符" : "",
  },
  knowledge: {
    title: "知识库", group: "资源调用", icon: "book", color: "#8cd6b6", description: "检索用户有权限访问的知识库目录",
    defaults: () => ({ query: "{{input}}\n{{previous}}", folder_ids: [], max_results: 5 }),
    outputs: [{ id: "output", label: "检索文本" }],
    summary: (config) => `${config.folder_ids.length ? `${config.folder_ids.length} 个目录` : "用户授权目录"} · ${config.max_results} 条片段`,
    validate: (config, resources) => !config.query?.trim() ? "请输入检索问题" : config.query.length > 12000 ? "检索问题过长" : !Number.isInteger(config.max_results) || config.max_results < 1 || config.max_results > 20 ? "片段数量必须为 1–20 的整数" : config.folder_ids.some((id) => !resources.knowledge_folders.some((folder) => folder.id === id)) ? "引用的知识库目录已不存在" : "",
  },
  http: {
    title: "HTTP 工具", group: "资源调用", icon: "link", color: "#e8bd88", description: "调用已配置的接口并返回响应文本",
    defaults: (resources) => ({ tool_id: resources.http_tools[0]?.id || "", parameters: {} }),
    outputs: [{ id: "output", label: "接口响应文本" }],
    summary: (config, resources) => resources.http_tools.find((tool) => tool.id === config.tool_id)?.name || "尚未选择工具",
    validate: (config, resources) => !resources.http_tools.some((tool) => tool.id === config.tool_id) ? "请选择有效的 HTTP 工具" : "",
  },
  condition: {
    title: "条件分支", group: "流程控制", icon: "branch", color: "#97bef4", description: "比较上游文本，选择成立或不成立分支",
    defaults: () => ({ operator: "contains", value: "" }),
    outputs: [{ id: "true", label: "成立" }, { id: "false", label: "不成立" }],
    summary: (config) => `${operators[config.operator] || "条件"} ${config.value || "待配置"}`,
    validate: (config) => !operators[config.operator] ? "请选择判断方式" : !config.value?.trim() ? "请输入比较内容" : config.value.length > 12000 ? "比较内容过长" : "",
  },
};
export const operators = { contains: "包含", not_contains: "不包含", equals: "等于", not_equals: "不等于" };

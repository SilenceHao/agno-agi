// Run with the Playwright browser_run_code tool against a static server on port 18777.
// All API requests are intercepted; no real accounts, workflows or external tools are modified.
async (page) => {
  // Reset the prior fixture through the editor's own discard confirmation when rerunning.
  if (await page.locator(".workflow-ide").count()) {
    await page.getByRole("button", { name: "返回工作流列表", exact: true }).click();
    if (await page.locator(".ide-dialog[open]").count()) await page.getByRole("button", { name: "放弃更改并离开", exact: true }).click();
  }
  await page.unroute("**/*");
  await page.setViewportSize({ width: 1600, height: 1000 });
  const agentId = "11111111-1111-4111-8111-111111111111";
  const savedId = "44444444-4444-4444-8444-444444444444";
  const fixtures = { workflows: [], writes: [], errors: [], failSave: false, failRun: false };
  const errors = (error) => fixtures.errors.push(error.message);
  page.on("pageerror", errors);
  const assert = (condition, message) => { if (!condition) throw new Error(message); };
  const stage = (name) => page.evaluate((value) => { window.__ideTestStage = value; }, name);
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url()), method = route.request().method();
    let payload = {}, status = 200;
    if (url.pathname === "/api/auth/me") payload = { authenticated: true, user: { id: "test", username: "admin", is_super_admin: true } };
    else if (url.pathname === "/api/admin/agents") payload = [{ id: agentId, name: "编辑器验收", slug: "demo-agent", provider: "deepseek", status: "published" }];
    else if (url.pathname === "/api/tools") payload = [];
    else if (url.pathname === "/api/admin/resources") payload = { knowledge_folders: [{ id: "22222222-2222-4222-8222-222222222222", name: "测试知识库" }], http_tools: [{ id: "33333333-3333-4333-8333-333333333333", name: "测试接口", method: "GET" }] };
    else if (url.pathname === "/api/admin/workflows" && method === "GET") payload = fixtures.workflows;
    else if (url.pathname.startsWith("/api/admin/workflows")) {
      const body = route.request().postData() ? route.request().postDataJSON() : null;
      fixtures.writes.push({ url: url.pathname, method, body });
      const id = url.pathname.split("/")[4];
      if ((method === "POST" && !id) || method === "PUT") {
        if (fixtures.failSave) { status = 409; payload = { detail: "工作流名称已存在" }; }
        else { payload = { ...body, id: savedId, status: "draft" }; fixtures.workflows = [payload]; }
      } else if (url.pathname.endsWith("/publish") || url.pathname.endsWith("/disable")) {
        payload = { ...fixtures.workflows[0], status: url.pathname.endsWith("/publish") ? "published" : "disabled" }; fixtures.workflows = [payload];
      } else if (url.pathname.endsWith("/run")) {
        if (fixtures.failRun) { status = 403; payload = { detail: "工作流包含未授权知识库目录" }; }
        else payload = { output: "验收运行结果", steps: fixtures.workflows[0].nodes.map((node, index) => ({ index: index + 1, node_id: node.id, name: node.name, status: index === 2 ? "skipped" : "completed", output: `节点输出 ${node.name}` })) };
      } else if (method === "DELETE") fixtures.workflows = [];
    }
    await route.fulfill({ status, contentType: "application/json", body: JSON.stringify(payload) });
  });
  await page.route(`**/admin/${agentId}`, async (route) => {
    const response = await route.fetch({ url: "http://127.0.0.1:18777/templates/admin.html" });
    await route.fulfill({ response });
  });
  await page.goto(`http://127.0.0.1:18777/admin/${agentId}`);
  await page.evaluate(() => window.loadAgents());
  await page.evaluate((id) => window.openAgentWorkspaceFromPath(id), agentId);
  await page.locator('.nav-item[data-view="workflows"]').click();
  await page.locator("#workflow-create").click();
  await page.locator(".workflow-ide").waitFor();
  await stage("fullscreen denial preserves editor");
  const canvasBeforeFullscreen = await page.locator(".ide-canvas").boundingBox();
  await page.evaluate(() => {
    document.querySelector(".workflow-ide").requestFullscreen = () => Promise.reject(new Error("not granted"));
  });
  await page.getByRole("button", { name: "全屏编辑", exact: true }).click();
  await page.locator(".ide-notice").filter({ hasText: "浏览器未允许进入全屏" }).waitFor();
  const canvasFullscreen = await page.locator(".ide-canvas").boundingBox();
  assert(canvasFullscreen.width === canvasBeforeFullscreen.width, "Denied fullscreen changed layout");
  assert(await page.locator(".ide-library").isVisible(), "Denied fullscreen hid node library");
  assert(await page.locator(".ide-inspector").isVisible(), "Denied fullscreen hid inspector");
  assert(await page.getByRole("button", { name: "全屏编辑", exact: true }).getAttribute("aria-pressed") === "false", "Denied fullscreen reported success");
  await page.getByRole("button", { name: "关闭提示", exact: true }).click();
  await page.evaluate(() => { delete document.querySelector(".workflow-ide").requestFullscreen; });
  await stage("library and auto-connection");
  await page.getByLabel("搜索节点", { exact: true }).fill("不存在的节点");
  assert(await page.locator(".ide-library-node").count() === 0, "Node library search failed");
  await page.getByLabel("搜索节点", { exact: true }).fill("");
  const add = (name) => page.locator(".ide-library-node").filter({ hasText: name }).click();
  await add("知识库"); await add("智能体");
  await page.waitForFunction(() => document.querySelectorAll(".react-flow__edge-workflow").length === 1);
  const nodeIds = await page.locator(".react-flow__node-step").evaluateAll((nodes) => nodes.map((node) => node.dataset.id));
  const handle = (id, name, type) => page.locator(`.react-flow__node[data-id="${id}"] .react-flow__handle.${type}[data-handleid="${name}"]`);
  const drag = async (from, to) => {
    await from.hover();
    const a = await from.boundingBox(), b = await to.boundingBox();
    assert(a && b, "Missing drag endpoints");
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(80);
    await page.mouse.move(a.x + a.width / 2 + 25, a.y + a.height / 2, { steps: 5 });
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 25 });
    await page.waitForTimeout(80);
    await page.mouse.up();
  };
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await page.waitForFunction(() => document.querySelector(".ide-workflow-title").innerText.includes("已保存"));
  const original = { ...fixtures.workflows[0].nodes[0].position };
  const card = page.locator(`.react-flow__node[data-id="${nodeIds[0]}"] header`);
  const box = await card.boundingBox();
  await page.mouse.move(box.x + 80, box.y + 15); await page.mouse.down(); await page.mouse.move(box.x + 130, box.y + 85, { steps: 12 }); await page.mouse.up();
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await page.waitForFunction(() => document.querySelector(".ide-workflow-title").innerText.includes("已保存"));
  assert(fixtures.workflows[0].nodes[0].position.y !== original.y, "Node drag not persisted");
  await page.getByRole("button", { name: "撤销 (Ctrl Z)", exact: true }).click();
  await page.getByRole("button", { name: "重做 (Ctrl Shift Z)", exact: true }).click();
  const transfer = await page.evaluateHandle(() => new DataTransfer());
  await stage("drop and JSON validation");
  await page.locator(".ide-library-node").filter({ hasText: "HTTP 工具" }).dispatchEvent("dragstart", { dataTransfer: transfer });
  const canvas = await page.locator(".ide-canvas").boundingBox();
  await page.locator(".ide-canvas").dispatchEvent("drop", { dataTransfer: transfer, clientX: canvas.x + 160, clientY: canvas.y + 420 });
  await transfer.dispose();
  await page.getByLabel("请求参数 · JSON", { exact: true }).fill('{"bad":');
  await page.getByRole("button", { name: "保存", exact: true }).click();
  assert(await page.locator(".ide-issues").isVisible(), "Invalid JSON not blocked");
  await page.getByLabel("请求参数 · JSON", { exact: true }).fill('{"query":"{{input}}"}');
  await add("条件分支"); await page.getByLabel("比较内容", { exact: true }).fill("yes");
  await page.getByRole("button", { name: "自动布局", exact: true }).click();
  // Wait for React Flow's viewport transition, not an application network operation.
  await page.waitForTimeout(350);
  const allIds = await page.locator(".react-flow__node-step").evaluateAll((nodes) => nodes.map((node) => node.dataset.id));
  await stage("branch connection");
  await drag(handle(allIds[3], "true", "source"), handle(allIds[0], "input", "target"));
  await page.waitForFunction(() => document.querySelectorAll(".react-flow__edge-workflow").length === 3);
  const beforeCycle = await page.locator(".react-flow__edge-workflow").count();
  await stage("cycle rejection");
  await drag(handle(allIds[1], "output", "source"), handle(allIds[2], "input", "target"));
  assert(await page.locator(".react-flow__edge-workflow").count() === beforeCycle, "Cycle was accepted");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await page.waitForFunction(() => document.querySelector(".ide-workflow-title").innerText.includes("已保存"));
  const branch = fixtures.workflows[0].edges.find((edge) => edge.source_handle === "true");
  await stage("edge reconnect");
  const branchElement = page.locator(`.react-flow__edge[data-id="${branch.id}"]`);
  await branchElement.dispatchEvent("click");
  await drag(branchElement.locator(".react-flow__edgeupdater-target"), handle(allIds[1], "input", "target"));
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await page.waitForFunction(() => document.querySelector(".ide-workflow-title").innerText.includes("已保存"));
  assert(fixtures.workflows[0].edges.find((edge) => edge.source_handle === "true").target === allIds[1], "Edge reconnect failed");
  await page.locator(`.react-flow__node[data-id="${allIds[1]}"]`).click({ button: "right" });
  await stage("copy and delete");
  await page.locator(".ide-context-menu button").filter({ hasText: "复制节点" }).click();
  await page.keyboard.press("Control+v");
  await page.waitForFunction(() => document.querySelectorAll(".react-flow__node-step").length === 5);
  await page.keyboard.press("Delete");
  await page.waitForFunction(() => document.querySelectorAll(".react-flow__node-step").length === 4);
  await page.getByRole("button", { name: "发布", exact: true }).click();
  await stage("publish and validation failures");
  await page.waitForFunction(() => document.querySelector(".ide-workflow-title").innerText.includes("已发布"));
  await page.locator(`.react-flow__node[data-id="${allIds[1]}"]`).click();
  await page.getByLabel("节点名称", { exact: true }).fill("回答生成");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await page.getByRole("button", { name: "取消", exact: true }).click();
  assert(fixtures.workflows[0].status === "published", "Cancel changed server status");
  fixtures.failSave = true;
  await page.getByRole("button", { name: "发布", exact: true }).click();
  await page.getByText("工作流名称已存在", { exact: true }).waitFor();
  assert(await page.getByLabel("节点名称", { exact: true }).inputValue() === "回答生成", "Save error discarded edits");
  fixtures.failSave = false;
  await page.getByRole("button", { name: "发布", exact: true }).click();
  await page.waitForFunction(() => document.querySelector(".ide-workflow-title").innerText.includes("已保存"));
  await page.getByRole("button", { name: "调试", exact: true }).click();
  await stage("debug and permission errors");
  await page.getByLabel("测试输入", { exact: true }).fill("编排测试");
  await page.getByRole("button", { name: "运行", exact: true }).click();
  await page.getByText("验收运行结果", { exact: true }).waitFor();
  assert(await page.locator(".ide-node.skipped").count() === 1, "Skipped result not displayed");
  fixtures.failRun = true;
  await page.getByRole("button", { name: "运行", exact: true }).click();
  await page.locator(".ide-debug-results .ide-validation").waitFor();
  assert((await page.locator(".ide-debug-results").innerText()).includes("未授权"), "Permission error not displayed");
  await page.getByRole("button", { name: "收起调试面板", exact: true }).click();
  await stage("exit, reload and resize");
  await page.getByLabel("节点名称", { exact: true }).fill("未保存编辑");
  await page.getByRole("button", { name: "返回工作流列表", exact: true }).click();
  await page.getByRole("button", { name: "取消", exact: true }).click();
  assert(await page.locator(".workflow-ide").isVisible(), "Cancel exit closed editor");
  await page.getByRole("button", { name: "返回工作流列表", exact: true }).click();
  await page.getByRole("button", { name: "放弃更改并离开", exact: true }).click();
  await page.locator(".workflow-card").click();
  assert(await page.locator(".ide-node").count() === 4, "Saved graph did not reload");
  await page.setViewportSize({ width: 900, height: 700 });
  await page.getByRole("button", { name: "收起节点库", exact: true }).click();
  await page.getByRole("button", { name: "收起配置面板", exact: true }).click();
  assert(await page.locator(".ide-collapsed-panel").count() === 2, "Panel collapse failed");
  await page.getByRole("button", { name: "展开配置面板", exact: true }).click();
  await page.getByRole("button", { name: "展开节点库", exact: true }).click();
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.getByRole("button", { name: "自动布局", exact: true }).click();
  await page.waitForTimeout(300);
  page.off("pageerror", errors);
  assert(fixtures.errors.length === 0, fixtures.errors.join("\n"));
  return { passed: true, requests: fixtures.writes.length, scenarios: "search, add, drag/drop, connect, cycle rejection, reconnect, JSON validation, undo/redo, copy/delete, save, publish, failure recovery, run, permissions, exit confirmation, reload, panel resize", graph: fixtures.workflows[0], errors: fixtures.errors };
}

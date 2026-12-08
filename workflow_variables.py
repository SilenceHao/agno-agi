"""Typed workflow references over JSON values; no expression evaluation or attribute access."""
from copy import deepcopy
import json
import math
import re

TYPES = {"string", "integer", "number", "boolean", "object", "array", "any"}
TOKEN = re.compile(r"\{\{node:([^:{}]+):([^{}]*)\}\}")
BUILTIN_OUTPUTS = {
    "agent": {"": "object", "/output": "string"},
    "knowledge": {"": "object", "/output": "string", "/documents": "array"},
    "http": {"": "object", "/output": "string", "/status_code": "integer", "/content_type": "string", "/body": "any"},
    "condition": {"": "object", "/output": "string", "/matched": "boolean"},
}
MAX_PARAMETER_DEPTH = 32


def validate_parameter_structure(parameters):
    pending = [(parameters, 0)]
    while pending:
        value, depth = pending.pop()
        if depth > MAX_PARAMETER_DEPTH:
            raise ValueError("请求参数嵌套不能超过 32 层。")
        if isinstance(value, dict):
            pending.extend((child, depth + 1) for child in value.values())
        elif isinstance(value, list):
            pending.extend((child, depth + 1) for child in value)
    try:
        serialized = json.dumps(parameters, ensure_ascii=False, allow_nan=False)
    except (ValueError, TypeError) as exc:
        raise ValueError("请求参数必须是有效的 JSON 值。") from exc
    if len(serialized) > 12000:
        raise ValueError("请求参数配置不能超过 12,000 字符。")


def pointer_parts(path):
    if not isinstance(path, str) or len(path) > 500 or (path and not path.startswith("/")) or re.search(r"[{}\x00-\x1f]|~(?![01])", path):
        raise ValueError("字段路径必须是 JSON Pointer，例如 /body/data/amount；完整结果使用空路径。")
    return [part.replace("~1", "/").replace("~0", "~") for part in path.split("/")[1:]] if path else []


def read_pointer(value, path):
    for part in pointer_parts(path):
        if isinstance(value, dict) and part in value:
            value = value[part]
        elif isinstance(value, list) and re.fullmatch(r"0|[1-9][0-9]*", part) and int(part) < len(value):
            value = value[int(part)]
        else:
            raise ValueError(f"输出字段 {path} 不存在，请检查接口响应和输出字段定义。")
    return value


def matches_type(value, expected):
    return {
        "any": lambda: True, "string": lambda: isinstance(value, str),
        "integer": lambda: isinstance(value, int) and not isinstance(value, bool),
        "number": lambda: (isinstance(value, int) and not isinstance(value, bool)) or (isinstance(value, float) and math.isfinite(value)),
        "boolean": lambda: isinstance(value, bool), "object": lambda: isinstance(value, dict),
        "array": lambda: isinstance(value, list),
    }[expected]()


def compatible(actual, expected):
    return expected == "any" or actual == expected or (actual == "integer" and expected == "number")


def validate_parameter_bindings(node, parameters):
    definitions = {parameter["name"]: parameter for parameter in parameters}
    for target, reference in node["config"].get("bindings", {}).items():
        parts = pointer_parts(target)
        parameter = definitions.get(parts[1])
        if parameter is None:
            raise ValueError(f"节点“{node['name']}”引用的请求参数 {parts[1]} 未在工具中定义。")
        if len(parts) > 2 and parameter["type"] not in {"object", "array"}:
            raise ValueError(f"节点“{node['name']}”的参数 {parts[1]} 不支持嵌套字段。")
        if len(parts) == 2 and not compatible(reference["type"], parameter["type"]):
            raise ValueError(f"节点“{node['name']}”参数 {parts[1]} 需要 {parameter['type']}，引用变量为 {reference['type']}。")


def output_schema(node):
    return {**BUILTIN_OUTPUTS[node["type"]], **{item["path"]: item["type"] for item in node["config"].get("output_fields", [])}}


def normalize_variable_config(kind, raw, clean):
    """Only retain validated optional extensions, leaving legacy documents unchanged."""
    if kind == "http":
        validate_parameter_structure(clean["parameters"])
    if "output_fields" in raw:
        fields = raw["output_fields"]
        if kind != "http" or not isinstance(fields, list) or len(fields) > 100:
            raise ValueError("仅 HTTP 节点可声明响应字段，最多 100 项。")
        seen, normalized = set(), []
        for field in fields:
            if not isinstance(field, dict):
                raise ValueError("输出字段格式无效。")
            path, field_type = field.get("path"), field.get("type")
            pointer_parts(path)
            if (path != "/body" and not path.startswith("/body/")) or path in seen or not isinstance(field_type, str) or field_type not in TYPES - {"any"}:
                raise ValueError("自定义输出字段必须是 /body 或其子路径，路径不能重复，且需选择明确类型。")
            label = field.get("label", path)
            if not isinstance(label, str) or len(label) > 100:
                raise ValueError("输出字段名称不能超过 100 字符。")
            normalized.append({"path": path, "type": field_type, "label": label})
            seen.add(path)
        clean["output_fields"] = normalized
    if kind == "condition" and "subject" in raw:
        if not isinstance(raw["subject"], str) or len(raw["subject"]) > 12000:
            raise ValueError("条件判断对象必须是文本。")
        clean["subject"] = raw["subject"]
    if "bindings" in raw:
        bindings = raw["bindings"]
        if not isinstance(bindings, dict) or len(bindings) > 100:
            raise ValueError("每个节点最多配置 100 个变量引用。")
        allowed = {"agent": {"/prompt"}, "knowledge": {"/query"}, "condition": {"/subject", "/value"}, "http": set()}[kind]
        normalized = {}
        for target, reference in bindings.items():
            pointer_parts(target)
            if kind == "http":
                if not target.startswith("/parameters/"):
                    raise ValueError("HTTP 变量只允许绑定到请求参数。")
            elif target not in allowed:
                raise ValueError("此节点字段不支持变量引用。")
            if not isinstance(reference, dict) or set(reference) != {"node_id", "path", "type"}:
                raise ValueError("变量引用必须包含来源节点、字段路径和类型。")
            if not isinstance(reference["node_id"], str) or not isinstance(reference["type"], str) or reference["type"] not in TYPES:
                raise ValueError("变量来源或类型无效。")
            pointer_parts(reference["path"])
            if any(target.startswith(existing + "/") or existing.startswith(target + "/") for existing in normalized):
                raise ValueError("不能同时绑定一个参数对象及其内部字段。")
            if target == "/subject":
                clean.setdefault("subject", "")
            read_pointer(clean, target)
            normalized[target] = dict(reference)
        clean["bindings"] = normalized


def upstream_ids(node_id, edges):
    found, pending = set(), [node_id]
    while pending:
        target = pending.pop()
        for edge in edges:
            if edge["target"] == target and edge["source"] not in found:
                found.add(edge["source"])
                pending.append(edge["source"])
    return found - {node_id}


def template_values(node):
    config = deepcopy(node["config"])
    for target in config.get("bindings", {}):
        parent = read_pointer(config, target.rsplit("/", 1)[0])
        key = pointer_parts(target)[-1]
        parent[int(key) if isinstance(parent, list) else key] = None
    if node["type"] == "http":
        def strings(value):
            if isinstance(value, str):
                yield value
            elif isinstance(value, dict):
                for child in value.values():
                    yield from strings(child)
            elif isinstance(value, list):
                for child in value:
                    yield from strings(child)
        return list(strings(config["parameters"]))
    fields = {"agent": ["prompt"], "knowledge": ["query"], "condition": ["subject", "value"]}[node["type"]]
    return [config[field] for field in fields if isinstance(config.get(field), str)]


def validate_variable_graph(nodes, edges):
    by_id = {node["id"]: node for node in nodes}
    for node in nodes:
        ancestors = upstream_ids(node["id"], edges)
        references = list(node["config"].get("bindings", {}).values())
        for text in template_values(node):
            for match in TOKEN.finditer(text):
                references.append({"node_id": match[1], "path": match[2], "type": None})
            if "{{node:" in TOKEN.sub("", text):
                raise ValueError(f"节点“{node['name']}”的变量占位符格式无效。")
        for reference in references:
            source, path = reference["node_id"], reference["path"]
            pointer_parts(path)
            if source == "input":
                schema = {"": "string"}
            elif source not in ancestors or source not in by_id:
                raise ValueError(f"节点“{node['name']}”引用了不存在或非上游的节点，请检查连线。")
            else:
                schema = output_schema(by_id[source])
            if path not in schema:
                raise ValueError(f"节点“{node['name']}”引用的字段 {path} 尚未声明或已删除。")
            if reference["type"] is not None and reference["type"] != schema[path]:
                raise ValueError(f"节点“{node['name']}”的引用类型与上游声明不一致，请重新选择。")


def variable_value(reference, results, initial_input):
    source = reference["node_id"]
    if source == "input":
        value = read_pointer(initial_input, reference["path"])
    else:
        result = results.get(source)
        if not result or result["status"] != "completed":
            raise ValueError(f"引用节点 {source} 未执行或被分支跳过，不能读取其输出。")
        value = read_pointer(result["variables"], reference["path"])
    if not matches_type(value, reference.get("type") or "any"):
        raise ValueError(f"引用字段 {reference['path']} 的实际值不符合 {reference['type']} 类型。")
    return deepcopy(value)


def as_text(value):
    return value if isinstance(value, str) else json.dumps(value, ensure_ascii=False, allow_nan=False)


def debug_input_preview(value, max_chars):
    text = as_text(value)
    return text if len(text) <= max_chars else text[:max_chars] + "\n[调试预览已截断，实际执行参数保持完整]"


def render_template(text, initial_input, previous_output, results, nodes):
    # A single pass prevents model/API output containing placeholders from being evaluated again.
    pattern = re.compile(r"\{\{input\}\}|\{\{previous\}\}|" + TOKEN.pattern)
    def replace(match):
        if match[0] == "{{input}}":
            return initial_input
        if match[0] == "{{previous}}":
            return previous_output
        schema = {"": "string"} if match[1] == "input" else output_schema(nodes[match[1]])
        return as_text(variable_value({"node_id": match[1], "path": match[2], "type": schema[match[2]]}, results, initial_input))
    return pattern.sub(replace, text)


def resolve_node_config(node, initial_input, previous_output, results, nodes):
    config = deepcopy(node["config"])
    def render(value):
        if isinstance(value, str):
            return render_template(value, initial_input, previous_output, results, nodes)
        if isinstance(value, list):
            return [render(child) for child in value]
        if isinstance(value, dict):
            return {key: render(child) for key, child in value.items()}
        return value
    bindings = config.get("bindings", {})
    fields = {"agent": ["prompt"], "knowledge": ["query"], "http": ["parameters"], "condition": ["subject", "value"]}[node["type"]]
    # Bindings take precedence over fixed values; do not evaluate their dormant templates.
    for target, reference in bindings.items():
        parts = pointer_parts(target)
        parent = read_pointer(config, target.rsplit("/", 1)[0])
        key = int(parts[-1]) if isinstance(parent, list) else parts[-1]
        parent[key] = None
    for field in fields:
        if field in config:
            config[field] = render(config[field])
    for target, reference in bindings.items():
        value = variable_value(reference, results, initial_input)
        parent = read_pointer(config, target.rsplit("/", 1)[0])
        key = pointer_parts(target)[-1]
        parent[int(key) if isinstance(parent, list) else key] = value if node["type"] == "http" else as_text(value)
    return config

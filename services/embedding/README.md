# 课程语义检索

Node 从当前登录学生的课程中选择知识点和课件正文，通过标准输入传给本地 Python 进程。Python 使用多语言 MiniLM 的 CPU ONNX 模型，按 128 个 token 分段，相邻片段重叠 24 个 token。掩码平均池化后归一化，输出 384 维向量。查询向量不写入缓存。课程资料向量以模型文件版本、分词器版本和片段 token 的摘要为键，最多缓存 20,000 条。每次检索只使用当前传入的资料。

## 环境

两个 Python 服务共用项目根目录的 .venv。Windows 可在项目根目录运行以下命令。已有匹配版本的系统 NumPy 和 ONNX Runtime 时，可在创建环境时增加 --system-site-packages。

~~~powershell
python -m venv .venv
.venv/Scripts/python.exe -m pip install -e ./services/ai -r services/embedding/requirements.txt
~~~

模型目录使用 paraphrase-multilingual-MiniLM-L12-v2，包含 tokenizer.json 和 onnx/model_quint8_avx2.onnx。ARM64 会优先使用目录中的 onnx/model_qint8_arm64.onnx。目录写入本机 services/embedding/model.local，或通过 TL_EMBEDDING_DIR 指定。模型权重、虚拟环境与本机路径不提交。部署时同时保留 services/embedding/search.py 并使用项目根目录作为工作目录。应用启动沿用 setup.bat 和 start.bat。

## 检查

GitHub Actions 在 Windows、Linux、macOS 上安装相同的推理依赖，并通过 `python services/embedding/prepare-model.py data/cache/ci-minilm` 准备固定版本的真实模型。脚本会校验下载及缓存文件，模型权重无需加入仓库。

```powershell
node --import tsx --test tests/local-embedding.test.ts
```

普通及流式答疑通过 X-Course-Retrieval 响应头报告 hybrid、keyword 或 none。hybrid 表示两条召回路径均可用，不代表一定有匹配资料。前端将命中资料展示为相关链接。当前稀疏检索与语义相似度权重分别为 0.6 和 0.4。纯语义命中还需相似度至少 0.40 且距第一名不超过 0.10。这些是初始参数，需结合实际课程标注样本评测。

同一 Node 进程一次只运行一个推理子进程。并发占用、模型未配置、输入超过 8 MiB、推理超时 12 秒或结果无效时使用关键词检索。即使缓存命中，仍需启动 Python、加载模型、分词及计算查询向量。大规模部署前需测试并发与延迟。

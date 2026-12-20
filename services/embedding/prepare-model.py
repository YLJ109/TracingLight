"""Prepare the pinned public MiniLM artifacts for verification."""

import hashlib
import os
from pathlib import Path
import platform
import sys
from tempfile import NamedTemporaryFile
from time import sleep
from urllib.request import urlopen


MODEL_URL = (
    'https://huggingface.co/sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2'
    '/resolve/86741b4e3f5cb7765a600d3a3d55a0f6a6cb443d'
)
TOKENIZER = ('tokenizer.json', '2c3387be76557bd40970cec13153b3bbf80407865484b209e655e5e4729076b8')
AVX2 = ('onnx/model_quint8_avx2.onnx', '98a01d88b7de996cdea58c32ca71208c09968d143798814b2ea09d3439dc334f')
ARM64 = ('onnx/model_qint8_arm64.onnx', '783fea82d71a58179b830a4dbd2d58447e640609e98eedf9ffa12622d375a672')


def download(root: Path, relative: str, expected: str) -> None:
    destination = root / relative
    if destination.is_file():
        with destination.open('rb') as cached:
            if hashlib.file_digest(cached, 'sha256').hexdigest() == expected:
                return
    destination.parent.mkdir(parents=True, exist_ok=True)
    for attempt in range(3):
        with NamedTemporaryFile(dir=destination.parent, delete=False) as temp:
            staging = Path(temp.name)
            try:
                digest = hashlib.sha256()
                with urlopen(f'{MODEL_URL}/{relative}', timeout=60) as response:
                    for block in iter(lambda: response.read(1024 * 1024), b''):
                        temp.write(block)
                        digest.update(block)
                if digest.hexdigest() != expected:
                    raise ValueError(f'Model checksum mismatch: {relative}')
                temp.close()
                staging.replace(destination)
                return
            except OSError:
                if attempt == 2:
                    raise
                sleep(2 ** attempt)
            finally:
                temp.close()
                staging.unlink(missing_ok=True)


def main() -> None:
    root = Path(sys.argv[1]).resolve()
    model = ARM64 if platform.machine().lower() in {'arm64', 'aarch64'} else AVX2
    for relative, digest in (TOKENIZER, model):
        download(root, relative, digest)
    if env_file := os.environ.get('GITHUB_ENV'):
        with open(env_file, 'a', encoding='utf-8') as output:
            output.write(f'TL_EMBEDDING_PYTHON={sys.executable}\nTL_EMBEDDING_DIR={root}\n')
    print(f'MiniLM ready: {model[0]}')


if __name__ == '__main__':
    main()

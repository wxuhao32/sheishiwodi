"""启动入口：python run.py（等价 uvicorn main:app）。"""
import uvicorn

import config

if __name__ == "__main__":
    uvicorn.run(
        "main:app",
        host=config.HOST,
        port=config.PORT,
        log_level="debug" if config.DEBUG else "info",
    )

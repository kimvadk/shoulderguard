# Маленький локальный сервер: открывает страницу по адресу http://localhost:8000
# Виден только на этом компьютере.
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


class Handler(SimpleHTTPRequestHandler):
    # На некоторых Windows файлы .js отдаются с неправильным типом — задаём явно
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript"}

    def end_headers(self):
        # Чтобы после изменения настроек хватало обычного обновления страницы
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


handler = partial(Handler, directory=str(Path(__file__).parent))
print("Откройте в браузере: http://localhost:8000")
ThreadingHTTPServer(("127.0.0.1", 8000), handler).serve_forever()

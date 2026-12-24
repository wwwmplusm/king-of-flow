import http.client
from pathlib import Path
import tempfile
import threading
import unittest
from unittest.mock import patch

import server


class Recordings(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.folder = tempfile.TemporaryDirectory()
        cls.root = Path(cls.folder.name)
        files = cls.root / 'audio' / 'mix'
        files.mkdir(parents=True)
        cls.data = bytes(range(256)) * 400
        cls.asset = '/audio/mix/acoustic-2.mp3'
        (files / 'acoustic-2.mp3').write_bytes(cls.data)
        (files / 'other.mp3').write_bytes(b'unpublished')
        (files / 'acoustic-3.mp3').symlink_to(cls.root / 'work.wav')
        (cls.root / 'work.wav').write_bytes(b'private')
        cls.httpd = server.ThreadingHTTPServer(('127.0.0.1', 0), server.Handler)
        cls.port = cls.httpd.server_port
        cls.config = patch.multiple(server, ROOT=cls.root, PORT=cls.port)
        cls.config.start()
        cls.thread = threading.Thread(target=cls.httpd.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()
        cls.thread.join()
        cls.httpd.server_close()
        cls.config.stop()
        cls.folder.cleanup()

    def request(self, path=None, method='GET', **headers):
        conn = http.client.HTTPConnection('127.0.0.1', self.port, timeout=5)
        try:
            conn.request(method, path or self.asset, headers=headers)
            res = conn.getresponse()
            return res.status, res.headers, res.read()
        finally:
            conn.close()

    def test_full_file_and_metadata(self):
        code, headers, body = self.request(method='HEAD')
        self.assertEqual((code, headers['Content-Type'], headers['Accept-Ranges'], body),
                         (200, 'audio/mpeg', 'bytes', b''))
        self.assertEqual(int(headers['Content-Length']), len(self.data))
        self.assertEqual(self.request(self.asset + '?v=1')[2], self.data)

    def test_seek(self):
        for spec, first, stop in [('0-0', 0, 1), ('190-80322', 190, 80323),
                                  ('90000-', 90000, 102400), ('-17', 102383, 102400),
                                  ('102395-999999', 102395, 102400)]:
            with self.subTest(spec=spec):
                code, headers, body = self.request(Range='bytes=' + spec)
                self.assertEqual((code, body), (206, self.data[first:stop]))
                self.assertEqual(headers['Content-Range'], f'bytes {first}-{stop-1}/102400')
                self.assertEqual(int(headers['Content-Length']), stop - first)
        for spec in ('102400-', '55-12', '-0'):
            code, headers, _ = self.request(Range='bytes=' + spec)
            self.assertEqual((code, headers['Content-Range']), (416, 'bytes */102400'))

    def test_only_public_recording_names(self):
        for path in ('/work.wav', '/audio/mix/other.mp3', '/audio/mix/acoustic-3.mp3',
                     '/audio/mix/../../work.wav', '/audio/mix/acoustic-1.mp3', '/audio/acoustic-2.mp3'):
            for method in ('GET', 'HEAD'):
                with self.subTest(path=path, method=method):
                    self.assertEqual(self.request(path, method)[0], 404)
        self.assertEqual(self.request(Host="invalid")[0], 403)

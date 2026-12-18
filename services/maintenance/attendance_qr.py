import sys

import cv2


def encode(text):
    matrix = cv2.QRCodeEncoder_create().encode(text)
    padded = cv2.copyMakeBorder(matrix, 4, 4, 4, 4, cv2.BORDER_CONSTANT, value=255)
    image = cv2.resize(padded, None, fx=8, fy=8, interpolation=cv2.INTER_NEAREST)
    ok, data = cv2.imencode('.png', image)
    if not ok:
        raise ValueError('QR encoding failed')
    return data.tobytes()


if __name__ == '__main__':
    sys.stdout.buffer.write(encode(sys.stdin.buffer.read(1024).decode('utf-8')))

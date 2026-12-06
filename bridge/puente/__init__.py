"""Programa puente entre la app web de accesos y los aparatos del edificio.

Escucha solo en 127.0.0.1 y recibe órdenes de la app por WebSocket.
Habla con los lectores (serial RS485) y las controladoras (TCP) — o con un
simulador mientras no se conozcan los protocolos reales.
"""

VERSION = "0.1.0"

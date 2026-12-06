class ErrorPuente(Exception):
    """Error que se devuelve a la app con un código estable y un mensaje en español."""

    def __init__(self, codigo: str, mensaje: str):
        super().__init__(mensaje)
        self.codigo = codigo
        self.mensaje = mensaje

    def a_dict(self) -> dict:
        return {"codigo": self.codigo, "mensaje": self.mensaje}

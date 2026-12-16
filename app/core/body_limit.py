"""Ограничение тела запроса до полной обработки multipart."""
from starlette.exceptions import HTTPException
from starlette.responses import JSONResponse


class BodyLimitMiddleware:
    def __init__(self, app, maximum=11*1024*1024):
        self.app=app
        self.maximum=maximum

    async def __call__(self, scope, receive, send):
        if scope['type']!='http':
            return await self.app(scope,receive,send)
        headers=dict(scope.get('headers',[]))
        try:
            declared=int(headers.get(b'content-length',b'0'))
        except ValueError:
            declared=self.maximum+1
        if declared>self.maximum:
            return await JSONResponse({'detail':'Тело запроса слишком большое'},status_code=413)(scope,receive,send)
        received=0
        async def limited_receive():
            nonlocal received
            message=await receive()
            received+=len(message.get('body',b''))
            if received>self.maximum:
                raise HTTPException(413,'Тело запроса слишком большое')
            return message
        return await self.app(scope,limited_receive,send)

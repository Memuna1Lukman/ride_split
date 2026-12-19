from fastapi import HTTPException,Depends,status,APIRouter,Response,Request
from .. import models,utils,schemas,oauth
from ..database import get_db
from sqlalchemy.orm import Session
from fastapi.security.oauth2 import OAuth2PasswordRequestForm
from ..config import settings
from ..services.rate_limit_service import RedisRateLimiter

router = APIRouter(
    tags= ["Authentication"],
    prefix="/auth"
)

def enforce_login_rate_limit(request: Request) -> None:
    key = request.client.host if request.client else "unknown"
    RedisRateLimiter().check(key)

@router.post("/login")
def login_user(
    request: Request,
    response:Response,
    user:OAuth2PasswordRequestForm=Depends(),db:Session = Depends(get_db)):
    enforce_login_rate_limit(request)
    normalized_email = user.username.strip().lower()
    check_user = db.query(models.User).filter(models.User.email == normalized_email).first()
    if not check_user:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN,detail=f"Invalid Credentials")

    verify_password = utils.verify_password(user.password,check_user.password_hash)
    if not verify_password:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN,detail=f"Invalid Credentials")

    
    access_token = oauth.create_token(data={"owner_id": check_user.id})
    # reponse in the cookie form
    response.set_cookie(
        key="access_token",
        value = f"Bearer {access_token}",
        httponly= True,
        secure=settings.cookie_secure,
        samesite="lax",
        max_age=settings.access_token_expire_minutes*60
    )

    return {"message": "Login successful"}   



@router.post("/")
def logout_user (
    response:Response
):
    response.set_cookie(
        key="access_token",
        value = "",
        httponly= True,
        secure=settings.cookie_secure,
        samesite="lax",
        max_age=0
        )
    
    return {"message": "Logout successful"}

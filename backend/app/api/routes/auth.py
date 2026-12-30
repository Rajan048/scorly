"""Authentication routes."""
import re

from fastapi import APIRouter, Depends, HTTPException

from app.core.email_service import (
    check_otp_resend_limit,
    create_otp_record,
    invalidate_latest_otp,
    normalize_email,
    send_otp_email,
    verify_otp,
)
from app.core.rate_limit import limiter, rate_limit_dependency
from app.core.security import create_access_token, get_password_hash, verify_password
from app.models.teacher import Teacher
from app.models.user import User
from app.schemas.user import (
    ForgotPasswordRequest,
    ResetPasswordRequest,
    Token,
    UserLogin,
    VerifyOTPRequest,
)

router = APIRouter(prefix="/auth", tags=["Authentication"])

GENERIC_FORGOT_RESPONSE = {
    "message": "If an account exists for this email, password reset instructions will be sent",
}


async def _find_user_by_email(email: str):
    return await User.find_one(
        {"email": {"$regex": f"^{re.escape(normalize_email(email))}$", "$options": "i"}}
    )


@router.post("/login", response_model=Token, dependencies=[Depends(rate_limit_dependency("login", 10, 300))])
async def login(credentials: UserLogin):
    """Login with email and password. Role is derived from the stored user record."""
    clean_email = normalize_email(credentials.email)
    if not limiter.check(f"login:email:{clean_email}", 5, 300):
        raise HTTPException(status_code=429, detail="Too many requests. Please try again later.")

    user = await _find_user_by_email(clean_email)
    if not user or not verify_password(credentials.password, user.password):
        raise HTTPException(status_code=401, detail="Invalid credentials")

    # credentials.role is accepted for UI compatibility but never trusted.
    if user.role == "teacher":
        teacher = await Teacher.find_one(Teacher.user_id == user.id)
        if not teacher:
            teacher = Teacher(
                user_id=user.id,
                name=user.name,
                email=user.email,
                subject="General",
                employee_id=f"EMP{str(user.id)[-4:]}",
            )
            await teacher.insert()

    access_token = create_access_token(
        data={"sub": str(user.id), "email": user.email, "role": user.role}
    )
    return Token(
        access_token=access_token,
        user={
            "id": str(user.id),
            "name": user.name,
            "email": user.email,
            "role": user.role,
            "created_at": user.created_at,
        },
    )


@router.post(
    "/forgot-password",
    dependencies=[Depends(rate_limit_dependency("forgot-password", 5, 900))],
)
async def forgot_password(data: ForgotPasswordRequest):
    """Send OTP if the account exists; always return the same response."""
    clean_email = normalize_email(data.email)
    await check_otp_resend_limit(clean_email, "password_reset")
    user = await _find_user_by_email(clean_email)
    if user:
        otp = await create_otp_record(clean_email, "password_reset")
        delivered = await send_otp_email(clean_email, otp)
        if not delivered:
            await invalidate_latest_otp(clean_email, "password_reset")
    return dict(GENERIC_FORGOT_RESPONSE)


@router.post(
    "/verify-otp",
    dependencies=[Depends(rate_limit_dependency("verify-otp", 10, 300))],
)
async def verify_otp_endpoint(data: VerifyOTPRequest):
    """Validate an OTP without consuming it (password reset consumes it)."""
    if await verify_otp(data.email, data.otp, consume=False):
        return {"message": "OTP verified successfully", "verified": True}
    raise HTTPException(status_code=400, detail="Invalid or expired OTP")


@router.post(
    "/reset-password",
    dependencies=[Depends(rate_limit_dependency("reset-password", 10, 300))],
)
async def reset_password(data: ResetPasswordRequest):
    """Reset password using a valid, unconsumed OTP."""
    if not await verify_otp(data.email, data.otp, consume=True):
        raise HTTPException(status_code=400, detail="Invalid or expired OTP")

    user = await _find_user_by_email(data.email)
    if not user:
        raise HTTPException(status_code=400, detail="Invalid or expired OTP")

    user.password = get_password_hash(data.new_password)
    await user.save()
    return {"message": "Password reset successfully"}

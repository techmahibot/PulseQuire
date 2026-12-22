import time

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app.controllers.account import lock_account
from app.services.ranges import range_status
from app.store import current_user, database, decode, digest, hosted, records

router = APIRouter(prefix="/api/v1/family")


class ShareRequest(BaseModel):
    email: str = Field(pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$", max_length=254)
    consent: bool = Field(strict=True)


@router.get("/sharing")
def access_list(viewer: int = Depends(current_user)):
    with database() as db:
        outgoing = db.execute(
            "SELECT f.id AS profile_id, g.viewer_id, u.profile FROM family_access g "
            "JOIN records f ON f.id=g.profile_id JOIN users u ON u.id=g.viewer_id "
            "WHERE f.owner=? AND f.kind='family' ORDER BY g.granted_at DESC", (viewer,),
        )
        grants = [dict(profile_id=row["profile_id"], viewer_id=row["viewer_id"],
                       email=decode(row["profile"])["email"]) for row in outgoing]
        incoming = db.execute(
            "SELECT f.id, f.payload, u.profile AS owner_profile FROM family_access g "
            "JOIN records f ON f.id=g.profile_id JOIN users u ON u.id=f.owner "
            "JOIN verified_emails v ON v.owner=g.viewer_id "
            "WHERE g.viewer_id=? AND f.kind='family' ORDER BY g.granted_at DESC", (viewer,),
        )
        received = [dict(id=row["id"], name=decode(row["payload"])["name"],
                         shared_by=decode(row["owner_profile"])["name"]) for row in incoming]
    return dict(outgoing=grants, incoming=received)


@router.put("/{member_id}/shares")
def grant(member_id: int, data: ShareRequest, owner: int = Depends(current_user)):
    if not data.consent:
        raise HTTPException(400, "Confirm which reports the other account can read.")
    with database() as db:
        lock_account(db, "id", owner)
        if not db.execute("SELECT owner FROM verified_emails WHERE owner=?", (owner,)).fetchone():
            raise HTTPException(403, "Verify your email before sharing a profile.")
        profile = db.execute("SELECT id FROM records WHERE id=? AND owner=? AND kind='family'",
                             (member_id, owner)).fetchone()
        if not profile:
            raise HTTPException(404, "Family profile unavailable.")
        viewer = db.execute(
            "SELECT u.id FROM users u JOIN verified_emails v ON v.owner=u.id WHERE u.email=? AND u.id<>?",
            (digest(data.email.casefold()), owner),
        ).fetchone()
        if viewer is None:
            raise HTTPException(404, "Enter another PulseQuire account’s verified email address.")
        db.execute("INSERT INTO family_access(profile_id,viewer_id,granted_at) VALUES(?,?,?) "
                   "ON CONFLICT(profile_id,viewer_id) DO NOTHING", (member_id, viewer["id"], int(time.time())))
    return {"ok": True}


@router.delete("/{member_id}/shares/{viewer_id}")
def revoke(member_id: int, viewer_id: int, owner: int = Depends(current_user)):
    with database() as db:
        db.execute("DELETE FROM family_access WHERE profile_id=? AND viewer_id=? "
                   "AND profile_id IN (SELECT id FROM records WHERE owner=? AND kind='family')",
                   (member_id, viewer_id, owner))
    return {"ok": True}


@router.delete("/shared/{member_id}")
def leave(member_id: int, viewer: int = Depends(current_user)):
    with database() as db:
        db.execute("DELETE FROM family_access WHERE profile_id=? AND viewer_id=?", (member_id, viewer))
    return {"ok": True}


@router.get("/shared/{member_id}/reports")
def shared_reports(member_id: int, viewer: int = Depends(current_user)):
    with database() as db:
        if hosted:
            db.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
        else:
            db.execute("BEGIN")
        access = db.execute(
            "SELECT f.owner FROM family_access g JOIN records f ON f.id=g.profile_id "
            "JOIN verified_emails v ON v.owner=g.viewer_id "
            "WHERE g.profile_id=? AND g.viewer_id=? AND f.kind='family'", (member_id, viewer),
        ).fetchone()
        if not access:
            raise HTTPException(404, "Shared family profile unavailable.")
        reports = [report for report in records(db, access["owner"], "reports")
                   if report.get("family_id") == member_id]

    # Only expose the fields used by the read-only view, even if stored reports grow.
    reports = [{key: report[key] for key in ("id", "title", "date", "rows")} for report in reports]
    for report in reports:
        for row in report["rows"]:
            row["status"] = range_status(row["value"], row["unit"], row["reference"])
    return sorted(reports, key=lambda report: report["date"], reverse=True)

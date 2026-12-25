import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/api-org-role";
import { createClient } from "@/lib/supabase/server";

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Your session has ended. Sign in again." }, { status: 401 });

  const body = await request.json();
  const { orgId, roomNumber, capacity, floor, monthlyRent, notes } = body;
  if (!orgId || !roomNumber) {
    return NextResponse.json({ error: "orgId and roomNumber required" }, { status: 400 });
  }

  const denied = await requirePermission(supabase, orgId, "manage_housing");
  if (denied) return denied;

  const { data, error } = await supabase
    .from("housing_rooms")
    .insert({
      org_id: orgId,
      room_number: roomNumber,
      capacity: capacity ?? 1,
      floor: floor ?? 1,
      monthly_rent: monthlyRent ?? null,
      notes: notes ?? null,
    })
    .select()
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(data, { status: 201 });
}

export async function DELETE(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Your session has ended. Sign in again." }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });

  const { data: room } = await supabase.from("housing_rooms").select("org_id").eq("id", id).maybeSingle();
  if (!room) return NextResponse.json({ error: "We couldn't find that room." }, { status: 404 });
  const denied = await requirePermission(supabase, String(room.org_id), "manage_housing");
  if (denied) return denied;

  const { error } = await supabase.from("housing_rooms").delete().eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ success: true });
}

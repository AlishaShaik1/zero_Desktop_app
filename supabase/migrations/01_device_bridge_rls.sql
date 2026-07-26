-- Scope the device-bridge channel to its owner. Topic format: "device-bridge:<user_id>".
-- realtime.topic() returns the channel name the client subscribed to.

create policy "device_bridge_select_own"
on "realtime"."messages"
for select
to authenticated
using ( realtime.topic() = 'device-bridge:' || (select auth.uid())::text );

create policy "device_bridge_insert_own"
on "realtime"."messages"
for insert
to authenticated
with check ( realtime.topic() = 'device-bridge:' || (select auth.uid())::text );

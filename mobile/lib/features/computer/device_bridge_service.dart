import 'dart:async';
import 'package:supabase_flutter/supabase_flutter.dart';

enum BridgeStatus { offline, connecting, connected }

class DeviceBridgeService {
  DeviceBridgeService._();
  static final instance = DeviceBridgeService._();

  RealtimeChannel? _channel;
  final _statusController = StreamController<BridgeStatus>.broadcast();
  Stream<BridgeStatus> get statusStream => _statusController.stream;

  final _taskStepController = StreamController<Map<String, dynamic>>.broadcast();
  Stream<Map<String, dynamic>> get taskStepStream => _taskStepController.stream;

  BridgeStatus _status = BridgeStatus.offline;
  BridgeStatus get status => _status;

  void _setStatus(BridgeStatus s) {
    _status = s;
    _statusController.add(s);
  }

  Future<void> connect() async {
    final client = Supabase.instance.client;
    final userId = client.auth.currentUser?.id;
    if (userId == null) {
      throw StateError('Must be signed in before connecting the device bridge');
    }

    _setStatus(BridgeStatus.connecting);

    _channel = client.channel(
      'device-bridge:$userId',
      opts: const RealtimeChannelConfig(private: true),
    )
      ..onBroadcast(
        event: 'ack',
        callback: (payload) {
          print('[DeviceBridge] Command ACK received: $payload');
        },
      )
      ..onBroadcast(
        event: 'task_step',
        callback: (payload) {
          print('[DeviceBridge] Task step update: $payload');
          _taskStepController.add(payload);
        },
      )
      ..onBroadcast(
        event: 'command_result',
        callback: (payload) {
          print('[DeviceBridge] Command final result: $payload');
          _taskStepController.add(payload);
        },
      )
      ..onPresenceSync((payload) {
        final state = _channel!.presenceState();
        final desktopOnline = state.any(
          (p) => p.presences.any((pr) => pr.payload['device'] == 'desktop'),
        );
        _setStatus(desktopOnline ? BridgeStatus.connected : BridgeStatus.offline);
      })
      ..subscribe((status, [error]) {
        if (status == RealtimeSubscribeStatus.channelError ||
            status == RealtimeSubscribeStatus.timedOut) {
          _setStatus(BridgeStatus.offline);
        }
      });
  }

  Future<void> sendCommand(String content) async {
    if (_channel == null) {
      throw StateError('Bridge not connected — call connect() first');
    }
    final commandId = 'cmd_${DateTime.now().millisecondsSinceEpoch}';
    await _channel!.sendBroadcastMessage(
      event: 'command',
      payload: {
        'id': commandId,
        'type': 'command',
        'content': content,
        'timestamp': DateTime.now().toUtc().toIso8601String(),
      },
    );
  }

  Future<void> disconnect() async {
    await _channel?.unsubscribe();
    _channel = null;
    _setStatus(BridgeStatus.offline);
  }
}

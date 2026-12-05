import 'dart:convert';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'api.dart';

const apiBaseUrl = String.fromEnvironment('API_BASE_URL',
    defaultValue: 'http://10.0.2.2:3000');

class Session {
  Session._();
  static final Session instance = Session._();
  final _storage = const FlutterSecureStorage();
  ApiClient? api;
  Map<String, dynamic>? user;

  bool get signedIn => api?.token != null && user != null;
  bool get isOwner => user?['role'] == 'owner';

  Future<void> restore() async {
    final token = await _storage.read(key: 'access_token');
    final rawUser = await _storage.read(key: 'user');
    if (token == null || rawUser == null) return;
    api = ApiClient(baseUrl: apiBaseUrl, token: token);
    try {
      user = Map<String, dynamic>.from(jsonDecode(rawUser) as Map);
      await api!.get('/auth/me');
    } catch (_) {
      await signOut();
    }
  }

  Future<void> setLogin(Map<String, dynamic> response) async {
    final token = response['token'] as String;
    user = Map<String, dynamic>.from(response['user'] as Map);
    api = ApiClient(baseUrl: apiBaseUrl, token: token);
    await _storage.write(key: 'access_token', value: token);
    await _storage.write(key: 'user', value: jsonEncode(user));
  }

  Future<void> signOut() async {
    api = null;
    user = null;
    await _storage.deleteAll();
  }
}

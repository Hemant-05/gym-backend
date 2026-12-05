import 'dart:convert';
import 'package:http/http.dart' as http;

class ApiException implements Exception {
  ApiException(this.message, [this.statusCode]);
  final String message;
  final int? statusCode;
  @override
  String toString() => message;
}

class ApiClient {
  ApiClient({required this.baseUrl, required this.token});
  final String baseUrl;
  String? token;

  Uri _uri(String path, [Map<String, String>? query]) =>
      Uri.parse('$baseUrl/v1$path').replace(queryParameters: query);
  Map<String, String> get _headers => {
        'Content-Type': 'application/json',
        if (token != null) 'Authorization': 'Bearer $token'
      };

  Future<dynamic> get(String path, [Map<String, String>? query]) async =>
      _read(await http.get(_uri(path, query), headers: _headers));
  Future<dynamic> post(String path, [Object? body]) async => _read(await http
      .post(_uri(path), headers: _headers, body: jsonEncode(body ?? {})));
  Future<dynamic> patch(String path, [Object? body]) async => _read(await http
      .patch(_uri(path), headers: _headers, body: jsonEncode(body ?? {})));

  dynamic _read(http.Response response) {
    dynamic body;
    try {
      body = response.body.isEmpty ? null : jsonDecode(response.body);
    } catch (_) {
      throw ApiException(
          'The server returned an invalid response.', response.statusCode);
    }
    if (response.statusCode < 200 || response.statusCode >= 300)
      throw ApiException(
          body is Map && body['error'] != null
              ? body['error'].toString()
              : 'Request failed.',
          response.statusCode);
    return body;
  }
}

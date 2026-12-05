import 'dart:async';

import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;
import 'dart:convert';

const _baseUrl = String.fromEnvironment('API_BASE_URL',
    defaultValue: 'http://10.0.2.2:3000');

void main() => runApp(const GymManager());

class GymManager extends StatelessWidget {
  const GymManager({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Gym Manager',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        colorScheme: ColorScheme.fromSeed(seedColor: const Color(0xff00695c)),
        useMaterial3: true,
        inputDecorationTheme:
            const InputDecorationTheme(border: OutlineInputBorder()),
      ),
      home: const StartScreen(),
    );
  }
}

class Api {
  Api(this.token);
  String? token;
  Uri uri(String path) => Uri.parse('$_baseUrl/v1$path');

  Future<Map<String, dynamic>> request(String method, String path,
      [Map<String, dynamic>? body]) async {
    final headers = {
      'Content-Type': 'application/json',
      if (token != null) 'Authorization': 'Bearer $token'
    };
    late http.Response response;
    if (method == 'GET')
      response = await http.get(uri(path), headers: headers);
    else if (method == 'PATCH')
      response = await http.patch(uri(path),
          headers: headers, body: jsonEncode(body ?? {}));
    else
      response = await http.post(uri(path),
          headers: headers, body: jsonEncode(body ?? {}));
    final decoded = response.body.isEmpty
        ? <String, dynamic>{}
        : jsonDecode(response.body) as Map<String, dynamic>;
    if (response.statusCode < 200 || response.statusCode > 299)
      throw Exception(decoded['error'] ?? 'Request failed');
    return decoded;
  }
}

Future<void> registerFcm(Api api) async {
  try {
    await Firebase.initializeApp();
    await FirebaseMessaging.instance.requestPermission();
    final token = await FirebaseMessaging.instance.getToken();
    if (token != null) {
      await api.request(
          'POST', '/devices', {'fcmToken': token, 'platform': 'android'});
    }
  } catch (_) {
    // Firebase configuration is supplied only in environments using FCM.
  }
}

class StartScreen extends StatefulWidget {
  const StartScreen({super.key});
  @override
  State<StartScreen> createState() => _StartScreenState();
}

class _StartScreenState extends State<StartScreen> {
  final storage = const FlutterSecureStorage();
  bool loading = true;

  @override
  void initState() {
    super.initState();
    restore();
  }

  Future<void> restore() async {
    final token = await storage.read(key: 'token');
    if (!mounted) return;
    if (token == null) {
      setState(() => loading = false);
      return;
    }
    unawaited(registerFcm(Api(token)));
    Navigator.of(context).pushReplacement(MaterialPageRoute(
        builder: (_) => Home(api: Api(token), storage: storage)));
  }

  @override
  Widget build(BuildContext context) => loading
      ? const Scaffold(body: Center(child: CircularProgressIndicator()))
      : Login(storage: storage);
}

class Login extends StatefulWidget {
  const Login({super.key, required this.storage});
  final FlutterSecureStorage storage;
  @override
  State<Login> createState() => _LoginState();
}

class _LoginState extends State<Login> {
  final form = GlobalKey<FormState>();
  final gym = TextEditingController();
  final name = TextEditingController();
  final email = TextEditingController();
  final password = TextEditingController();
  bool register = false;
  bool busy = false;

  Future<void> submit() async {
    if (!form.currentState!.validate()) return;
    setState(() => busy = true);
    try {
      final api = Api(null);
      final result = await api.request(
          register ? 'POST' : 'POST',
          register ? '/auth/register-owner' : '/auth/login',
          register
              ? {
                  'gymName': gym.text,
                  'ownerName': name.text,
                  'email': email.text,
                  'password': password.text
                }
              : {'email': email.text, 'password': password.text});
      final token = result['token'] as String;
      await widget.storage.write(key: 'token', value: token);
      unawaited(registerFcm(Api(token)));
      if (!mounted) return;
      Navigator.of(context).pushReplacement(MaterialPageRoute(
          builder: (_) => Home(api: Api(token), storage: widget.storage)));
    } catch (error) {
      if (mounted) message(context, error.toString());
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 420),
              child: Form(
                key: form,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    const Icon(Icons.fitness_center, size: 64),
                    Text(register ? 'Set up your gym' : 'Gym Manager',
                        textAlign: TextAlign.center,
                        style: Theme.of(context).textTheme.headlineMedium),
                    const SizedBox(height: 24),
                    if (register) ...[
                      TextFormField(
                          controller: gym,
                          decoration:
                              const InputDecoration(labelText: 'Gym name'),
                          validator: required),
                      const SizedBox(height: 12),
                      TextFormField(
                          controller: name,
                          decoration:
                              const InputDecoration(labelText: 'Your name'),
                          validator: required),
                      const SizedBox(height: 12),
                    ],
                    TextFormField(
                        controller: email,
                        decoration: const InputDecoration(labelText: 'Email'),
                        validator: validEmail),
                    const SizedBox(height: 12),
                    TextFormField(
                        controller: password,
                        decoration:
                            const InputDecoration(labelText: 'Password'),
                        obscureText: true,
                        validator: required),
                    const SizedBox(height: 18),
                    FilledButton(
                        onPressed: busy ? null : submit,
                        child: Text(busy
                            ? 'Please wait…'
                            : register
                                ? 'Create gym'
                                : 'Sign in')),
                    TextButton(
                        onPressed: () => setState(() => register = !register),
                        child: Text(register
                            ? 'Already have an account? Sign in'
                            : 'New gym owner? Create your gym')),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class Home extends StatefulWidget {
  const Home({super.key, required this.api, required this.storage});
  final Api api;
  final FlutterSecureStorage storage;
  @override
  State<Home> createState() => _HomeState();
}

class _HomeState extends State<Home> {
  int tab = 0;
  @override
  Widget build(BuildContext context) {
    final pages = [
      Dashboard(api: widget.api),
      Members(api: widget.api),
      Account(api: widget.api, storage: widget.storage)
    ];
    return Scaffold(
      body: SafeArea(child: pages[tab]),
      bottomNavigationBar: NavigationBar(
        selectedIndex: tab,
        onDestinationSelected: (index) => setState(() => tab = index),
        destinations: const [
          NavigationDestination(
              icon: Icon(Icons.dashboard_outlined), label: 'Dashboard'),
          NavigationDestination(
              icon: Icon(Icons.people_outline), label: 'Members'),
          NavigationDestination(
              icon: Icon(Icons.settings_outlined), label: 'Settings'),
        ],
      ),
    );
  }
}

class Dashboard extends StatefulWidget {
  const Dashboard({super.key, required this.api});
  final Api api;
  @override
  State<Dashboard> createState() => _DashboardState();
}

class _DashboardState extends State<Dashboard> {
  late Future<Map<String, dynamic>> data;
  @override
  void initState() {
    super.initState();
    data = widget.api.request('GET', '/dashboard');
  }

  void refresh() =>
      setState(() => data = widget.api.request('GET', '/dashboard'));
  @override
  Widget build(BuildContext context) => FutureBuilder<Map<String, dynamic>>(
        future: data,
        builder: (context, snapshot) {
          if (snapshot.hasError)
            return Retry(error: snapshot.error, retry: refresh);
          if (!snapshot.hasData)
            return const Center(child: CircularProgressIndicator());
          final counts = snapshot.data!['counts'] as Map<String, dynamic>;
          return ListView(children: [
            TitleBar('Dashboard', refresh),
            Padding(
                padding: const EdgeInsets.all(16),
                child: Wrap(spacing: 8, runSpacing: 8, children: [
                  Count('Active', counts['active_count'], Colors.green),
                  Count('Ending soon', counts['expiring_soon_count'],
                      Colors.orange),
                  Count('Expired', counts['expired_count'], Colors.red),
                  Count('No plan', counts['no_subscription_count'], Colors.grey)
                ]))
          ]);
        },
      );
}

class Members extends StatefulWidget {
  const Members({super.key, required this.api});
  final Api api;
  @override
  State<Members> createState() => _MembersState();
}

class _MembersState extends State<Members> {
  late Future<Map<String, dynamic>> data;
  @override
  void initState() {
    super.initState();
    data = widget.api.request('GET', '/members');
  }

  void refresh() =>
      setState(() => data = widget.api.request('GET', '/members'));
  @override
  Widget build(BuildContext context) => Scaffold(
        floatingActionButton: FloatingActionButton(
            onPressed: () async {
              final saved = await Navigator.of(context).push<bool>(
                  MaterialPageRoute(
                      builder: (_) => MemberForm(api: widget.api)));
              if (saved == true) refresh();
            },
            child: const Icon(Icons.person_add)),
        body: FutureBuilder<Map<String, dynamic>>(
          future: data,
          builder: (context, snapshot) {
            if (snapshot.hasError)
              return Retry(error: snapshot.error, retry: refresh);
            if (!snapshot.hasData)
              return const Center(child: CircularProgressIndicator());
            final members = (snapshot.data!['members'] as List)
                .cast<Map<String, dynamic>>();
            return ListView(children: [
              TitleBar('Members', refresh),
              ...members.map((member) => ListTile(
                  leading: const Icon(Icons.person),
                  title: Text(member['full_name'].toString()),
                  subtitle: Text(
                      '${member['phone']} · ${member['membership_status'] ?? 'No membership'}')))
            ]);
          },
        ),
      );
}

class MemberForm extends StatefulWidget {
  const MemberForm({super.key, required this.api});
  final Api api;
  @override
  State<MemberForm> createState() => _MemberFormState();
}

class _MemberFormState extends State<MemberForm> {
  final form = GlobalKey<FormState>();
  final name = TextEditingController();
  final phone = TextEditingController();
  bool busy = false;
  Future<void> save() async {
    if (!form.currentState!.validate()) return;
    setState(() => busy = true);
    try {
      await widget.api.request('POST', '/members',
          {'fullName': name.text.trim(), 'phone': phone.text.trim()});
      if (mounted) Navigator.pop(context, true);
    } catch (error) {
      if (mounted) message(context, error.toString());
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
      appBar: AppBar(title: const Text('Add member')),
      body: Padding(
          padding: const EdgeInsets.all(16),
          child: Form(
              key: form,
              child: Column(children: [
                TextFormField(
                    controller: name,
                    decoration: const InputDecoration(labelText: 'Full name'),
                    validator: required),
                const SizedBox(height: 12),
                TextFormField(
                    controller: phone,
                    decoration: const InputDecoration(
                        labelText: 'WhatsApp number with country code'),
                    validator: required),
                const SizedBox(height: 20),
                FilledButton(
                    onPressed: busy ? null : save,
                    child: const Text('Save member'))
              ]))));
}

class Account extends StatelessWidget {
  const Account({super.key, required this.api, required this.storage});
  final Api api;
  final FlutterSecureStorage storage;
  @override
  Widget build(BuildContext context) => ListView(children: [
        const Padding(padding: EdgeInsets.all(20), child: Text('Settings')),
        ListTile(
            leading: const Icon(Icons.payments_outlined),
            title: const Text('Pricing and staff'),
            subtitle: const Text(
                'Owners manage plans, packages and staff through the protected API.'),
            onTap: () => Navigator.push(
                context, MaterialPageRoute(builder: (_) => Plans(api: api)))),
        ListTile(
            leading: const Icon(Icons.logout),
            title: const Text('Sign out'),
            onTap: () async {
              await storage.deleteAll();
              if (context.mounted)
                Navigator.of(context).pushAndRemoveUntil(
                    MaterialPageRoute(builder: (_) => Login(storage: storage)),
                    (_) => false);
            })
      ]);
}

class Plans extends StatefulWidget {
  const Plans({super.key, required this.api});
  final Api api;
  @override
  State<Plans> createState() => _PlansState();
}

class _PlansState extends State<Plans> {
  late Future<Map<String, dynamic>> data;
  @override
  void initState() {
    super.initState();
    data = widget.api.request('GET', '/plans');
  }

  @override
  Widget build(BuildContext context) => Scaffold(
      appBar: AppBar(title: const Text('Plans')),
      body: FutureBuilder<Map<String, dynamic>>(
          future: data,
          builder: (context, snapshot) {
            if (!snapshot.hasData)
              return const Center(child: CircularProgressIndicator());
            final plans =
                (snapshot.data!['plans'] as List).cast<Map<String, dynamic>>();
            return ListView(
                children: plans
                    .map((plan) => ListTile(
                        title: Text(plan['name'].toString()),
                        subtitle: Text('${plan['duration_months']} months'),
                        trailing: Text(
                            '₹${((plan['base_price_paise'] as num) / 100).toStringAsFixed(0)}')))
                    .toList());
          }));
}

class TitleBar extends StatelessWidget {
  const TitleBar(this.title, this.refresh, {super.key});
  final String title;
  final VoidCallback refresh;
  @override
  Widget build(BuildContext context) => Padding(
      padding: const EdgeInsets.fromLTRB(20, 20, 10, 8),
      child: Row(children: [
        Expanded(
            child:
                Text(title, style: Theme.of(context).textTheme.headlineSmall)),
        IconButton(onPressed: refresh, icon: const Icon(Icons.refresh))
      ]));
}

class Count extends StatelessWidget {
  const Count(this.name, this.value, this.color, {super.key});
  final String name;
  final dynamic value;
  final Color color;
  @override
  Widget build(BuildContext context) => SizedBox(
      width: 155,
      child: Card(
          color: color.withOpacity(.1),
          child: Padding(
              padding: const EdgeInsets.all(14),
              child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('${value ?? 0}',
                        style: TextStyle(fontSize: 24, color: color)),
                    Text(name)
                  ]))));
}

class Retry extends StatelessWidget {
  const Retry({super.key, required this.error, required this.retry});
  final Object? error;
  final VoidCallback retry;
  @override
  Widget build(BuildContext context) => Center(
          child: Column(mainAxisSize: MainAxisSize.min, children: [
        Text(error.toString()),
        OutlinedButton(onPressed: retry, child: const Text('Try again'))
      ]));
}

String? required(String? value) =>
    value == null || value.trim().isEmpty ? 'Required' : null;
String? validEmail(String? value) =>
    value != null && value.contains('@') ? null : 'Enter a valid email';
void message(BuildContext context, String value) =>
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(value)));

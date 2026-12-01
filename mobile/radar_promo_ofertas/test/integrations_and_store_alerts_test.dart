import 'dart:convert';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:radar_promo_ofertas/data/marketplace_catalog.dart';
import 'package:radar_promo_ofertas/main.dart';
import 'package:radar_promo_ofertas/models/offer.dart';
import 'package:radar_promo_ofertas/screens/integrations_screen.dart';
import 'package:radar_promo_ofertas/services/local_price_matches.dart';
import 'package:radar_promo_ofertas/services/price_alerts.dart';

void main() {
  setUp(() => SharedPreferences.setMockInitialValues({}));

  test('LocalPriceMatches respects optional store filter', () {
    final offers = [
      Offer.fromJson({'id': 'a', 'title': 'SSD NVMe 1TB', 'source': 'Amazon', 'currentPrice': 349.9}),
      Offer.fromJson({'id': 'b', 'title': 'SSD NVMe 1TB', 'source': 'Shopee', 'currentPrice': 329.9}),
    ];
    final amazonOnly = LocalPriceMatches.find(
      offers,
      query: 'SSD NVMe',
      maximumPrice: 400,
      store: 'Amazon',
    );
    expect(amazonOnly.map((o) => o.id).toList(), ['a']);
  });

  test('PriceAlerts honors saved_search_stores filter and matchingOfferIds ignores muted searches', () async {
    SharedPreferences.setMockInitialValues({
      'saved_searches': ['Air Fryer', 'SSD NVMe'],
      'saved_search_muted': ['SSD NVMe'],
      'saved_search_target_prices': jsonEncode({'Air Fryer': 350.0, 'SSD NVMe': 400.0}),
      'saved_search_stores': jsonEncode({'Air Fryer': 'Magalu'}),
    });
    final offers = [
      Offer.fromJson({'id': '1', 'title': 'Air Fryer 5L', 'source': 'Amazon', 'currentPrice': 299.0}),
      Offer.fromJson({'id': '2', 'title': 'Air Fryer 5L', 'source': 'Magalu', 'currentPrice': 319.0}),
      Offer.fromJson({'id': '3', 'title': 'SSD NVMe 1TB', 'source': 'Amazon', 'currentPrice': 289.0}),
    ];
    final alerts = await PriceAlerts.check(offers);
    expect(alerts.map((a) => a.offer.id).toList(), ['2']);
    final matchedIds = await PriceAlerts.matchingOfferIds(offers);
    expect(matchedIds, {'2'});
  });

  test('parseBrazilianPrice and formatRelativeOfferTime handle standard formats', () {
    expect(parseBrazilianPrice('1.299,90'), 1299.9);
    expect(parseBrazilianPrice('R\$ 450,50'), 450.5);
    expect(parseBrazilianPrice('0'), isNull);
    expect(parseBrazilianPrice('-10'), isNull);
    expect(parseBrazilianPrice('abc10'), isNull);
    expect(parseBrazilianPrice('12,34,56'), isNull);
    final now = DateTime(2026, 11, 28, 12, 0);
    expect(formatRelativeOfferTime(DateTime(2026, 11, 28, 11, 45), now: now), 'há 15 min');
    expect(formatRelativeOfferTime(DateTime(2026, 11, 28, 9, 0), now: now), 'há 3 h');
    expect(formatRelativeOfferTime(DateTime(2026, 11, 26, 12, 0), now: now), 'há 2 d');
  });

  test('catalog exposes 6 featured stores and 12 reference integrations', () {
    expect(featuredStores.length, 6);
    expect(marketplaceIntegrations.length, 12);
    expect(defaultTrendingSearches, containsAll(['PlayStation 5', 'Air Fryer', 'SSD NVMe']));
  });

  testWidgets('OfferCard shows alert highlight and triggers onCreateAlert without overflow at 320dp 200%', (tester) async {
    tester.view.physicalSize = const Size(320, 900);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    var alertTapped = false;
    await tester.pumpWidget(MaterialApp(
      builder: (context, child) => MediaQuery(
        data: MediaQuery.of(context).copyWith(textScaler: const TextScaler.linear(2)),
        child: child!,
      ),
      home: Scaffold(
        body: SingleChildScrollView(
          child: OfferCard(
            offer: Offer.fromJson({
              'id': 'a',
              'title': 'Smart TV 4K 55 Polegadas',
              'source': 'Amazon',
              'currentPrice': 1899.9,
              'originalPrice': 2499.9,
              'couponCode': 'RADAR100',
            }),
            favorite: false,
            matchesAlert: true,
            onFavorite: () {},
            onCreateAlert: () => alertTapped = true,
            onCopyCoupon: () {},
            onTap: () {},
          ),
        ),
      ),
    ));
    await tester.pumpAndSettle();
    expect(find.text('Corresponde ao seu alerta de preço salvo'), findsOneWidget);
    await tester.tap(find.byTooltip('Criar alerta de preço'));
    await tester.pump();
    expect(alertTapped, isTrue);
    expect(tester.takeException(), isNull);
  });

  testWidgets('IntegrationsScreen filters connectors and invokes onSelectStore', (tester) async {
    tester.view.physicalSize = const Size(360, 800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    String? selectedStore;
    await tester.pumpWidget(MaterialApp(
      home: IntegrationsScreen(onSelectStore: (s) => selectedStore = s),
    ));
    await tester.pumpAndSettle();
    expect(find.text('Amazon Brasil'), findsOneWidget);
    await tester.tap(find.text('Buscar ofertas').first);
    await tester.pumpAndSettle();
    expect(selectedStore, 'Amazon');

    await tester.tap(find.text('Infraestrutura & Feed'));
    await tester.pumpAndSettle();
    expect(find.text('Supabase Edge Function (Feed Público)'), findsOneWidget);
    expect(find.text('Amazon Brasil'), findsNothing);
    expect(tester.takeException(), isNull);
  });
}

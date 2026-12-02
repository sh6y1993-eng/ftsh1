import Foundation
import StoreKit
import Capacitor

/// Apple In-App Purchases with StoreKit 2 (iOS 15+).
///
/// The app never grants anything itself: every transaction's signed JWS is sent to the game server, which
/// verifies it with Apple's certificates and credits the account. A transaction is finished ONLY after the
/// server confirmed it (granted or already granted), so a purchase interrupted by a crash, a lost network or
/// the app being closed is delivered again by `Transaction.unfinished` / `Transaction.updates`.
@objc(NativeStoreKitPlugin)
public class NativeStoreKitPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "NativeStoreKitPlugin"
    public let jsName = "NativeStoreKit"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getProducts", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "purchase", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "finish", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "listUnfinished", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "startListening", returnType: CAPPluginReturnPromise)
    ]

    private var updatesTask: Task<Void, Never>?
    private var loadedProducts: [String: Product] = [:]

    deinit {
        updatesTask?.cancel()
    }

    private func describe(_ verification: VerificationResult<Transaction>) -> [String: Any] {
        let jws = verification.jwsRepresentation
        switch verification {
        case .verified(let tx):
            return ["jws": jws, "transactionId": String(tx.id), "productId": tx.productID, "locallyVerified": true]
        case .unverified(let tx, _):
            // The server re-verifies with Apple's certificates and rejects anything that is not genuine
            return ["jws": jws, "transactionId": String(tx.id), "productId": tx.productID, "locallyVerified": false]
        }
    }

    @objc func getProducts(_ call: CAPPluginCall) {
        let ids = call.getArray("productIds", String.self) ?? []
        Task {
            do {
                let products = try await Product.products(for: ids)
                var list: [[String: Any]] = []
                for p in products {
                    self.loadedProducts[p.id] = p
                    list.append([
                        "productId": p.id,
                        "displayName": p.displayName,
                        "description": p.description,
                        // Localised price in the player's own App Store currency
                        "displayPrice": p.displayPrice,
                        "currencyCode": p.priceFormatStyle.currencyCode
                    ])
                }
                call.resolve(["products": list])
            } catch {
                call.reject("تعذر تحميل منتجات المتجر من App Store", "PRODUCTS_FAILED", error)
            }
        }
    }

    @objc func purchase(_ call: CAPPluginCall) {
        guard let productId = call.getString("productId"),
              let tokenString = call.getString("appAccountToken"),
              let accountToken = UUID(uuidString: tokenString) else {
            call.reject("بيانات الشراء غير مكتملة", "BAD_REQUEST")
            return
        }
        Task {
            do {
                var product = self.loadedProducts[productId]
                if product == nil {
                    product = try await Product.products(for: [productId]).first
                }
                guard let product = product else {
                    call.reject("المنتج غير متاح حالياً", "PRODUCT_NOT_FOUND")
                    return
                }
                // appAccountToken binds the purchase to the signed-in game account (checked by the server)
                let result = try await product.purchase(options: [.appAccountToken(accountToken)])
                switch result {
                case .success(let verification):
                    var payload = self.describe(verification)
                    payload["status"] = "success"
                    call.resolve(payload)
                case .pending:
                    // e.g. Ask to Buy: the transaction arrives later through Transaction.updates
                    call.resolve(["status": "pending"])
                case .userCancelled:
                    call.resolve(["status": "cancelled"])
                @unknown default:
                    call.resolve(["status": "unknown"])
                }
            } catch {
                call.reject("تعذر إتمام الشراء", "PURCHASE_FAILED", error)
            }
        }
    }

    @objc func finish(_ call: CAPPluginCall) {
        guard let idString = call.getString("transactionId"), let txId = UInt64(idString) else {
            call.reject("رقم العملية غير صالح", "BAD_REQUEST")
            return
        }
        Task {
            for await verification in Transaction.unfinished {
                let tx: Transaction
                switch verification {
                case .verified(let t): tx = t
                case .unverified(let t, _): tx = t
                }
                if tx.id == txId {
                    await tx.finish()
                    call.resolve(["finished": true])
                    return
                }
            }
            call.resolve(["finished": false])
        }
    }

    @objc func listUnfinished(_ call: CAPPluginCall) {
        Task {
            var list: [[String: Any]] = []
            for await verification in Transaction.unfinished {
                list.append(self.describe(verification))
            }
            call.resolve(["transactions": list])
        }
    }

    @objc func startListening(_ call: CAPPluginCall) {
        if updatesTask == nil {
            updatesTask = Task.detached { [weak self] in
                for await verification in Transaction.updates {
                    guard let self = self else { return }
                    self.notifyListeners("transactionUpdated", data: self.describe(verification))
                }
            }
        }
        call.resolve(["listening": true])
    }
}

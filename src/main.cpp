#include <Geode/Geode.hpp>
#include <Geode/modify/PlayLayer.hpp>
#include <Geode/utils/web.hpp>
#include <algorithm>
#include <chrono>
#include <random>

using namespace geode::prelude;

static std::mt19937& rng() {
	static std::mt19937 gen{std::random_device{}()};
	return gen;
}

static float randRange(float a, float b) {
	return std::uniform_real_distribution<float>(a, b)(rng());
}

class $modify(PingLagPlayLayer, PlayLayer) {
	struct Fields {
		EventListener<web::WebTask> listener;
		std::chrono::steady_clock::time_point sentAt;
		bool inFlight = false;
		float pingTimer = 0.f;
		float jumpTimer = 0.f;
		float nextJump = 0.5f;
		int ping = 0;
		CCLabelBMFont* label = nullptr;
	};

	bool init(GJGameLevel* level, bool useReplay, bool dontCreateObjects) {
		if (!PlayLayer::init(level, useReplay, dontCreateObjects)) return false;

		auto f = m_fields.self();

		f->label = CCLabelBMFont::create("Ping: --", "bigFont.fnt");
		f->label->setScale(0.4f);
		f->label->setOpacity(150);
		f->label->setAnchorPoint({0.f, 1.f});
		auto winSize = CCDirector::get()->getWinSize();
		f->label->setPosition({6.f, winSize.height - 6.f});
		m_uiLayer->addChild(f->label, 100);

		f->listener.bind([f](web::WebTask::Event* e) {
			if (e->getValue()) {
				auto now = std::chrono::steady_clock::now();
				f->ping = (int)std::chrono::duration_cast<std::chrono::milliseconds>(now - f->sentAt).count();
				f->inFlight = false;
			} else if (e->isCancelled()) {
				f->inFlight = false;
			}
		});

		// primera medición de inmediato
		f->pingTimer = 999.f;
		return true;
	}

	void measurePing() {
		auto f = m_fields.self();
		if (f->inFlight) return;
		f->inFlight = true;
		f->sentAt = std::chrono::steady_clock::now();
		f->listener.setFilter(web::WebRequest().get("https://www.boomlings.com/"));
	}

	void postUpdate(float dt) {
		PlayLayer::postUpdate(dt);

		auto mod = Mod::get();
		auto f = m_fields.self();
		if (!mod->getSettingValue<bool>("enabled")) {
			if (f->label) f->label->setVisible(false);
			return;
		}
		if (f->label) f->label->setVisible(true);

		// --- medir ping ---
		int fake = (int)mod->getSettingValue<int64_t>("fake-ping");
		if (fake > 0) {
			f->ping = fake;
		} else {
			f->pingTimer += dt;
			if (f->pingTimer >= (float)mod->getSettingValue<double>("interval")) {
				f->pingTimer = 0.f;
				this->measurePing();
			}
		}

		int threshold = (int)mod->getSettingValue<int64_t>("threshold");
		if (f->label) {
			f->label->setString(fmt::format("Ping: {}ms", f->ping).c_str());
			f->label->setColor(f->ping > threshold ? ccColor3B{255, 80, 80} : ccColor3B{80, 255, 80});
		}

		if (f->ping <= threshold) return;
		if (!m_player1 || m_player1->m_isDead || m_levelEndAnimationStarted) return;

		// --- lag: teletransporte aleatorio ---
		float excess = (float)(f->ping - threshold);
		float strength = (float)mod->getSettingValue<double>("strength");

		f->jumpTimer += dt;
		if (f->jumpTimer < f->nextJump) return;
		f->jumpTimer = 0.f;

		// más ping = saltos más seguidos y más grandes
		float rate = std::clamp(excess / 100.f, 0.5f, 6.f); // saltos por segundo
		f->nextJump = randRange(0.4f, 1.6f) / rate;
		float dist = strength * std::clamp(excess / 200.f, 0.3f, 1.f);

		auto jump = [&](PlayerObject* p) {
			if (!p) return;
			auto pos = p->getPosition();
			pos.x += randRange(-dist, dist);
			pos.y += randRange(-dist, dist);
			p->setPosition(pos);
		};

		jump(m_player1);
		if (m_gameState.m_isDualMode) jump(m_player2);
	}
};

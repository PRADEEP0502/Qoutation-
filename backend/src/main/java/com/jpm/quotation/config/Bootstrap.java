package com.jpm.quotation.config;

import com.jpm.quotation.entity.AppUser;
import com.jpm.quotation.repository.Repos.RoleRepository;
import com.jpm.quotation.repository.Repos.UserRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/** Creates the first ADMIN only when ADMIN_USERNAME and ADMIN_PASSWORD are provided and no users exist. */
@Component
public class Bootstrap implements ApplicationRunner {
    private static final Logger log = LoggerFactory.getLogger(Bootstrap.class);
    private final AppProperties props;
    private final UserRepository users;
    private final RoleRepository roles;
    private final PasswordEncoder encoder;

    public Bootstrap(AppProperties props, UserRepository users, RoleRepository roles, PasswordEncoder encoder) {
        this.props = props; this.users = users; this.roles = roles; this.encoder = encoder;
    }

    @Override @Transactional
    public void run(ApplicationArguments args) {
        var b = props.bootstrap();
        if (users.count() > 0) return;
        if (b == null || isBlank(b.adminUsername()) || isBlank(b.adminPassword())) {
            log.warn("No users exist. Set ADMIN_USERNAME and ADMIN_PASSWORD to create the first administrator.");
            return;
        }
        if (b.adminPassword().length() < 10) throw new IllegalStateException("ADMIN_PASSWORD must be at least 10 characters");
        AppUser u = new AppUser();
        u.setUsername(b.adminUsername());
        u.setFullName("Administrator");
        u.setPasswordHash(encoder.encode(b.adminPassword()));
        u.getRoles().add(roles.findByName("ADMIN").orElseThrow());
        users.save(u);
        log.info("Created initial administrator '{}'", b.adminUsername());
    }

    private static boolean isBlank(String s) { return s == null || s.isBlank(); }
}
